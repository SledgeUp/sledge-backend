// Sledge backend HTTP server. Wraps B's consumer API (/api/v1) for a separately hosted
// frontend: CORS for the frontend origin, Supabase access tokens sent as Bearer headers, and
// the economics (sandbox credits) and Solana markets modules. Also serves Solana Actions
// (Blinks) and a public pool read used by the frontend's share pages and images.
import { createClient } from "@supabase/supabase-js";
import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  chainProof,
  createConsumerApi,
  economics,
  liveKit,
  overtimeVenue,
  postgres,
  solanaMarkets,
  type Database,
  type VerifiedIdentity,
} from "@vertigo/consumer-api";
import { mountActions } from "./actions";

export type ServerEnv = Record<string, string | undefined>;
export type Verifier = (token: string) => Promise<VerifiedIdentity | null>;

function exactOrigin(raw: string | undefined, name: string): string {
  if (!raw) throw new Error(`${name} is required`);
  const u = new URL(raw);
  if (u.origin !== raw) throw new Error(`${name} must be an exact origin like https://app.example.com`);
  if (u.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname))
    throw new Error(`${name} must use HTTPS outside localhost`);
  return raw;
}

/** Verifies a Supabase access token server-side and returns the stable subject and session. */
export function supabaseVerifier(url: string, publishableKey: string): Verifier {
  const client = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  return async (token) => {
    const { data: user, error } = await client.auth.getUser(token);
    if (error || !user.user) return null;
    const { data: claims, error: claimError } = await client.auth.getClaims(token);
    if (claimError || claims?.claims.sub !== user.user.id || typeof claims.claims.session_id !== "string") return null;
    return { subject: url + "|" + user.user.id, sessionId: claims.claims.session_id };
  };
}

export function createServer(env: ServerEnv, deps: { verify?: Verifier; db?: Database } = {}) {
  const frontend = exactOrigin(env.FRONTEND_ORIGIN, "FRONTEND_ORIGIN");
  // Both public hostnames serve the same production app during the domain transition.
  // Keep local and staging origins isolated, and use the configured origin for generated links.
  const productionOrigins = ["https://sledge.live", "https://sledgeup.vercel.app"];
  const frontendOrigins = productionOrigins.includes(frontend) ? productionOrigins : [frontend];
  const environment = env.CONSUMER_ENVIRONMENT ?? "sandbox";
  if (!["sandbox", "testnet"].includes(environment)) throw new Error("CONSUMER_ENVIRONMENT must be sandbox or testnet");
  const sandbox = environment === "sandbox";
  const mode=env.CONSUMER_ANALYTICS_MODE??"off";
  if(mode!=="off"&&mode!=="pilot")throw new Error("Invalid analytics mode.");
  const operatorIds=(env.CONSUMER_OPERATOR_USER_IDS??"").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean);
  if(operatorIds.some(id=>! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)))throw new Error("Invalid operator ID configuration.");
  const care={operatorIds,analytics:{enabled:mode==="pilot",environment:environment as "sandbox"|"testnet"}};
  const verify =
    deps.verify ??
    (env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY ? supabaseVerifier(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY) : async () => null);

  // The runtime connects as the least-privilege role, never the migration owner.
  let database: Promise<Database> | undefined = deps.db ? Promise.resolve(deps.db) : undefined;
  const db = async (): Promise<Database | undefined> => {
    if (database) return database;
    if (!env.CONSUMER_DATABASE_URL) return undefined;
    database = (async () => {
      const pool = postgres(env.CONSUMER_DATABASE_URL!);
      const { rows } = await pool.query<{ role: string }>("SELECT current_user AS role");
      if (rows[0]?.role !== "consumer_runtime") {
        await pool.close();
        throw new Error("Unexpected database role.");
      }
      return pool;
    })().catch((e) => {
      database = undefined;
      throw e;
    });
    return database;
  };

  const econ = economics({
    grantEpoch: Number(env.CONSUMER_GRANT_EPOCH ?? 1),
    venue: overtimeVenue({ apiKey: env.OVERTIME_API_KEY }),
  });
  const cluster = env.SOLANA_CLUSTER;
  const solana =
    env.SLEDGE_PROGRAM_ID && env.SLEDGE_MINT && env.SLEDGE_RELAYER_SECRET && (cluster === "devnet" || cluster === "localnet")
      ? solanaMarkets(
          {
            rpcUrl: env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com",
            cluster,
            programId: env.SLEDGE_PROGRAM_ID,
            mint: env.SLEDGE_MINT,
            relayerSecret: env.SLEDGE_RELAYER_SECRET,
            appOrigin: frontend,
            arbiterSecret: env.ARBITER_SECRET,
          },
          {
            jobSecret: env.CONSUMER_JOB_SECRET,
            replayPoolsEnabled: env.SLEDGE_REPLAY_POOLS_ENABLED === "1",
            analytics: care.analytics,
            relayerMinSol: Number(env.RELAYER_MIN_SOL ?? 2),
            cricketDataKey: env.CRICKETDATA_API_KEY,
            footballDataToken: env.FOOTBALL_DATA_TOKEN,
            operatorIds,
            disputeTimeoutHours: env.DISPUTE_TIMEOUT_HOURS ? Number(env.DISPUTE_TIMEOUT_HOURS) : undefined,
            deployment: {
              environment: (env.SLEDGE_DEPLOYMENT as "production" | "staging" | "local" | undefined) ??
                (env.VERCEL_ENV === "production" ? "production" : env.VERCEL_ENV ? "staging" : "local"),
              commit: (env.VERCEL_GIT_COMMIT_SHA ?? "local").slice(0, 7),
            },
            keeperIntervalSeconds: env.KEEPER_INTERVAL_SECONDS ? Number(env.KEEPER_INTERVAL_SECONDS) : undefined,
            alertWebhookUrl: env.OPS_ALERT_WEBHOOK_URL,
            livekit:
              env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET
                ? liveKit({ url: env.LIVEKIT_URL, apiKey: env.LIVEKIT_API_KEY, apiSecret: env.LIVEKIT_API_SECRET, serverUrl: env.LIVEKIT_HTTP_URL })
                : undefined,
          },
        )
      : null;

  const app = new Hono();
  app.get("/health", async (c) =>
    c.json({
      ok: true,
      solana: solana ? solana.chain.cluster : null,
      sandbox,
      relayer: solana ? await solana.relayerStatus().catch(() => null) : null,
      // Watched by the independent heartbeat (.github/workflows/keeper-heartbeat.yml).
      keeper: solana ? await db().then((d) => (d ? solana.keeperPulse(d) : null)).catch(() => null) : null,
    }),
  );

  // Public, chain-only reads and Solana Actions carry their own permissive CORS headers.
  if (solana) mountActions(app, solana, { frontend, apiOrigin: env.PUBLIC_API_ORIGIN, db: () => db().catch(() => undefined) });

  app.use(
    "/api/v1/*",
    cors({
      origin: frontendOrigins,
      allowHeaders: ["Content-Type", "Authorization"],
      allowMethods: ["GET", "POST", "PATCH", "OPTIONS"],
      maxAge: 600,
    }),
  );
  // Vercel Cron calls GET with `Authorization: Bearer $CRON_SECRET`; the drain is POST-only and
  // checks CONSUMER_JOB_SECRET, so forward it unchanged. Set CRON_SECRET to the same value.
  app.get("/api/v1/internal/jobs/drain", (c) =>
    app.fetch(new Request(c.req.url, { method: "POST", headers: { authorization: c.req.header("authorization") ?? "" } })),
  );
  app.all("/api/v1/*", async (c) => {
    const header = c.req.header("authorization");
    const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : null;
    let database: Database | undefined;
    try {
      database = await db();
    } catch {
      return c.json({ ok: false, error: { code: "UNAVAILABLE", message: "The database is not configured correctly." } }, 503);
    }
    const api = createConsumerApi({
      db: database,
      practiceEnabled: sandbox,
      care,
      matchdayFootballToken: env.FOOTBALL_DATA_TOKEN,
      matchdayChain: solana?.chain,
      communityChain: solana?.chain,
      activityChain: solana?.chain,
      // Share the exact CORS allowlist with the authenticated write guard.
      origin: frontend,
      allowedOrigins: frontendOrigins,
      authenticate: async () => (token ? verify(token) : null),
      jobSecret: env.CONSUMER_JOB_SECRET,
      walletProof: chainProof,
      mountEconomics: (a, d) => {
        // Read-only external discovery is served in every environment; sandbox credits only in sandbox.
        econ.mountVenue(a);
        if (sandbox) econ.mount(a, d);
        solana?.mount(a, d);
      },
      drainJobs:
        database && (sandbox || solana)
          ? async () => ({
              economics: sandbox ? await econ.drain(database!) : null,
              // Live rooms first, so a micro-pool opens or is proposed before the keeper settles; the
              // resolver runs last (leased, at most one at a time) so it never delays payouts.
              ...(solana ? await solana.drain(database!) : { live: null, solana: null, resolution: null }),
            })
          : undefined,
    });
    return api.fetch(c.req.raw);
  });
  return app;
}
