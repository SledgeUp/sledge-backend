import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  ConsumerError,
  id,
  profileInput,
  groupInput,
  groupEdit,
  inviteInput,
  inviteToken,
  roleInput,
  roomInput,
  teamInput,
  teamMemberInput,
  walletChallengeInput,
  walletVerifyInput,
  draftInput,
  draftRevisionInput,
  catalogSchema,
  type Catalog,
  type Principal,
  type ApiErrorCode,
  practiceRoundInput,
  practiceQuoteInput,
  practiceAction,
  practicePreferenceInput,
  parlayAction,
  parlayReceiptAction,
  carePreferencesInput,
  careCaseInput,
  careCaseAction,
  pilotAssignmentInput,
  moderationReasonInput,
} from "@vertigo/consumer-contracts";
import type { Database } from "./db";
import { resolvePrincipal, social, type VerifiedIdentity } from "./social";
import { fixtureCatalog } from "./catalog";
import type { WalletProofAdapter } from "./wallet-proof";
import { practice } from "./practice";
import { parlayPractice } from "./parlay";
import {care,type CareOptions} from "./care";
import { accountDetails, updateAccount, accountEditInput, referralInput, claimReferral, trackAccountSession, revokeOtherSessions } from "./account";
import { mountChat } from "./chat";
import { mountActivity, type ActivityChain } from "./activity";
import { mountMatchdayCompetitions } from "./matchday-competitions";
import { mountMatchdayParticipation } from "./matchday-participation";
import { mountMatchdays, type StandingsChain } from "./matchdays";
import { mountCommunity, type CommunityChain } from "./community";
import { footballData } from "./resolution/football-data";

type Env = { Variables: { actor: Principal | null } };
const statuses: Record<
  ApiErrorCode,
  400 | 401 | 403 | 404 | 409 | 410 | 429 | 500 | 503
> = {
  AUTH_REQUIRED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_INPUT: 400,
  CONFLICT: 409,
  EXPIRED: 410,
  RATE_LIMIT: 429,
  UNAVAILABLE: 503,
  INTERNAL: 500,
};
export type ApiOptions = {
  db?: Database;
  practiceEnabled?: boolean;
  origin: string;
  allowedOrigins?: readonly string[];
  authenticate: () => Promise<VerifiedIdentity | null>;
  jobSecret?: string;
  drainJobs?: () => Promise<unknown>;
  readPublicCatalog?: () => Promise<Catalog>;
  walletProof?: WalletProofAdapter;
  mountEconomics?: (app: Hono<Env>, db: Database) => void;
  care?:CareOptions;
  matchdayFootballToken?: string;
  matchdayChain?: StandingsChain;
  activityChain?: ActivityChain;
  communityChain?: CommunityChain;
};
export function createConsumerApi(options: ApiOptions) {
  const app = new Hono<Env>().basePath("/api/v1");
  const db = () => {
    if (!options.db)
      throw new ConsumerError(
        "UNAVAILABLE",
        "The consumer database is not configured.",
      );
    return options.db;
  };
  const s = () => social(db(), options.origin, options.walletProof,options.care?.analytics);
  const support=()=>care(db(),options.care);
  const p = () => {
    if (!options.practiceEnabled)
      throw new ConsumerError(
        "UNAVAILABLE",
        "Practice rounds are available in the sandbox environment.",
      );
    return practice(db());
  };
  const parlay = () => {
    if (!options.practiceEnabled)
      throw new ConsumerError(
        "UNAVAILABLE",
        "Parlay practice is available only in the sandbox.",
      );
    return parlayPractice(db());
  };
  const readCatalog = async () => {
    try {
      return catalogSchema.parse(
        options.readPublicCatalog
          ? await options.readPublicCatalog()
          : fixtureCatalog(),
      );
    } catch {
      throw new ConsumerError(
        "UNAVAILABLE",
        "The catalog could not be refreshed.",
      );
    }
  };
  const actor = (c: { get: (key: "actor") => Principal | null }) => {
    const a = c.get("actor");
    if (!a) throw new ConsumerError("AUTH_REQUIRED", "Sign in to continue.");
    return a;
  };
  const body = async <S extends z.ZodTypeAny>(
    c: { req: { text(): Promise<string> } },
    schema: S,
  ): Promise<z.output<S>> => {
    let raw: unknown;
    const text = await c.req.text();
    if (Buffer.byteLength(text) > 65536)
      throw new ConsumerError("INVALID_INPUT", "Request is too large.");
    try {
      raw = JSON.parse(text);
    } catch {
      throw new ConsumerError("INVALID_INPUT", "Invalid JSON.");
    }
    return schema.parse(raw);
  };
  app.use(
    "*",
    bodyLimit({
      maxSize: 65536,
      onError: (c) =>
        c.json(
          {
            ok: false,
            error: { code: "INVALID_INPUT", message: "Request is too large." },
          },
          413,
        ),
    }),
  );
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    c.header("Referrer-Policy", "no-referrer");
    const method = c.req.method;
    // Operator endpoints authenticate with the job secret, not a browser origin or session.
    const worker =
      c.req.path === "/api/v1/internal/jobs/drain" ||
      c.req.path === "/api/v1/internal/live/start";
    if (!["GET", "HEAD", "OPTIONS"].includes(method) && !worker) {
      if (!(options.allowedOrigins ?? [options.origin]).includes(c.req.header("origin") ?? ""))
        throw new ConsumerError(
          "FORBIDDEN",
          "Request origin is not permitted.",
        );
      if (!c.req.header("content-type")?.startsWith("application/json"))
        throw new ConsumerError("INVALID_INPUT", "Expected JSON request.");
      const len = Number(c.req.header("content-length") ?? 0);
      if (len > 65536)
        throw new ConsumerError("INVALID_INPUT", "Request is too large.");
    }
    if (
      worker ||
      c.req.path === "/api/v1/health" ||
      c.req.path === "/api/v1/catalog" ||
      /^\/api\/v1\/invites\/[^/]+\/preview$/.test(c.req.path)
    ) {
      c.set("actor", null);
      await next();
      return;
    }
    const identity = await options.authenticate();
    const guestToken =
      method === "POST" && /^\/api\/v1\/streams\/[^/]+\/token$/.test(c.req.path);
    if (
      !identity &&
      !guestToken &&
      !(
        method === "GET" &&
        (c.req.path === "/api/v1/groups" ||
          /^\/api\/v1\/community\/groups(?:\/[^/]+)?$/.test(c.req.path) ||
          c.req.path === "/api/v1/practice/discover" ||
          c.req.path === "/api/v1/explore" ||
          c.req.path === "/api/v1/stats" ||
          c.req.path === "/api/v1/status" ||
          /^\/api\/v1\/streams\/[^/]+$/.test(c.req.path) ||
          /^\/api\/v1\/live\/[^/]+$/.test(c.req.path) ||
          /^\/api\/v1\/groups\/[^/]+$/.test(c.req.path))
      )
    )
      throw new ConsumerError("AUTH_REQUIRED", "Sign in to continue.");
    const principal = identity ? await resolvePrincipal(db(), identity) : null;
    if (principal) await trackAccountSession(db(), principal, c.req.header("user-agent") ?? "Browser");
    c.set("actor", principal);
    await next();
  });
  app.onError((e, c) => {
    if (e instanceof z.ZodError)
      return c.json(
        {
          ok: false,
          error: {
            code: "INVALID_INPUT",
            message: e.issues[0]?.message ?? "Invalid input.",
          },
        },
        400,
      );
    if (e instanceof ConsumerError)
      return c.json({ ok: false, error: e.toBody() }, statuses[e.code]);
    console.error(
      "Consumer API request failed",
      e instanceof Error ? e.name : "Unknown",
    );
    return c.json(
      {
        ok: false,
        error: {
          code: "INTERNAL",
          message: "The request could not be completed. Try again.",
        },
      },
      500,
    );
  });
  app.notFound((c) =>
    c.json(
      { ok: false, error: { code: "NOT_FOUND", message: "Not found." } },
      404,
    ),
  );
  app.get("/health", async (c) => {
    const ready =
      !!options.db &&
      !!(
        await db().query(
          "SELECT 1 FROM consumer.migrations WHERE id='social_0001' AND EXISTS (SELECT 1 FROM consumer.migrations WHERE id='social_0004_care') AND EXISTS (SELECT 1 FROM consumer.migrations WHERE id='social_0003_parlay_practice') AND EXISTS (SELECT 1 FROM consumer.migrations WHERE id='markets_0001_solana_pools') AND (NOT $1::boolean OR EXISTS (SELECT 1 FROM consumer.migrations WHERE id='social_0002_practice'))",
          [!!options.practiceEnabled],
        )
      ).rows.length;
    if (!ready)
      throw new ConsumerError("UNAVAILABLE", "Consumer database is not ready.");
    return c.json({
      ok: true,
      data: {
        ready: true,
        version: options.practiceEnabled ? "b4-practice-0.1" : "b4-social-0.1",
      },
    });
  });
  app.get("/catalog", async (c) => {
    const provider = options.readPublicCatalog;
    try {
      const data = catalogSchema.parse(
        provider ? await provider() : fixtureCatalog(),
      );
      return c.json({ ok: true, data });
    } catch {
      // A failing real source must remain unavailable, never silently turn into sample markets.
      throw new ConsumerError(
        "UNAVAILABLE",
        "The catalog could not be refreshed.",
      );
    }
  });
  app.get("/me", async (c) =>
    c.json({ ok: true, data: await s().profile(actor(c)) }),
  );
  app.patch("/me", async (c) =>
    c.json({
      ok: true,
      data: await s().updateProfile(
        actor(c),
        (await body(c, profileInput)).displayName,
      ),
    }),
  );
  app.get("/account/details", async c => c.json({ ok:true,data:await accountDetails(db(),actor(c)) }));
  app.patch("/account/details", async c => c.json({ ok:true,data:await updateAccount(db(),actor(c),await body(c,accountEditInput)) }));
  app.post("/account/referral", async c => c.json({ ok:true,data:await claimReferral(db(),actor(c),(await body(c,referralInput)).code) }));
  app.post("/account/sessions/revoke-others", async c => c.json({ ok:true,data:await revokeOtherSessions(db(),actor(c)) }));
  app.get("/groups", async (c) =>
    c.json({ ok: true, data: await s().groups(c.get("actor")) }),
  );
  app.post("/groups", async (c) =>
    c.json(
      {
        ok: true,
        data: await s().createGroup(actor(c), await body(c, groupInput)),
      },
      201,
    ),
  );
  app.get("/groups/:id", async (c) =>
    c.json({
      ok: true,
      data: await s().group(id.parse(c.req.param("id")), c.get("actor")),
    }),
  );
  app.patch("/groups/:id", async (c) =>
    c.json({
      ok: true,
      data: await s().editGroup(
        actor(c),
        id.parse(c.req.param("id")),
        await body(c, groupEdit),
      ),
    }),
  );
  app.post("/groups/:id/join", async (c) =>
    c.json({
      ok: true,
      data: await s().joinPublic(actor(c), id.parse(c.req.param("id"))),
    }),
  );
  app.post("/groups/:id/members/:userId/role", async (c) => {
    const b=await body(c,roleInput);
    return c.json({
      ok: true,
      data: await s().changeRole(
        actor(c),
        id.parse(c.req.param("id")),
        id.parse(c.req.param("userId")),
        b.role,b.reason,
      ),
    });
  });
  app.post("/groups/:id/members/:userId/remove", async (c) =>
    c.json({
      ok: true,
      data: await s().removeMember(
        actor(c),
        id.parse(c.req.param("id")),
        id.parse(c.req.param("userId")),
        (await body(c,moderationReasonInput)).reason,
      ),
    }),
  );
  app.get("/groups/:id/invites", async (c) =>
    c.json({
      ok: true,
      data: await s().invites(actor(c), id.parse(c.req.param("id"))),
    }),
  );
  app.post("/groups/:id/invites", async (c) =>
    c.json(
      {
        ok: true,
        data: await s().createInvite(
          actor(c),
          id.parse(c.req.param("id")),
          await body(c, inviteInput),
        ),
      },
      201,
    ),
  );
  app.post("/invites/:id/revoke", async (c) =>
    c.json({
      ok: true,
      data: await s().revokeInvite(actor(c), id.parse(c.req.param("id")),(await body(c,moderationReasonInput)).reason),
    }),
  );
  app.get("/invites/:token/preview", async (c) =>
    c.json({
      ok: true,
      data: await s().previewInvite(inviteToken.parse(c.req.param("token"))),
    }),
  );
  app.post("/invites/:token/accept", async (c) =>
    c.json({
      ok: true,
      data: await s().acceptInvite(
        actor(c),
        inviteToken.parse(c.req.param("token")),
      ),
    }),
  );
  app.post("/groups/:id/rooms", async (c) =>
    c.json(
      {
        ok: true,
        data: await s().createRoom(
          actor(c),
          id.parse(c.req.param("id")),
          await body(c, roomInput),
        ),
      },
      201,
    ),
  );
  app.patch("/rooms/:id", async (c) =>
    c.json({
      ok: true,
      data: await s().editRoom(
        actor(c),
        id.parse(c.req.param("id")),
        await body(
          c,
          roomInput.extend({ version: z.number().int().positive() }),
        ),
      ),
    }),
  );
  app.post("/groups/:id/teams", async (c) =>
    c.json(
      {
        ok: true,
        data: await s().createTeam(
          actor(c),
          id.parse(c.req.param("id")),
          (await body(c, teamInput)).name,
        ),
      },
      201,
    ),
  );
  app.post("/teams/:id/members", async (c) => {
    const b = await body(c, teamMemberInput);
    return c.json({
      ok: true,
      data: await s().changeTeam(
        actor(c),
        id.parse(c.req.param("id")),
        b.userId,
        b.version,
        true,
      ),
    });
  });
  app.post("/teams/:id/members/remove", async (c) => {
    const b = await body(c, teamMemberInput);
    return c.json({
      ok: true,
      data: await s().changeTeam(
        actor(c),
        id.parse(c.req.param("id")),
        b.userId,
        b.version,
        false,
      ),
    });
  });
  app.get("/wallets", async (c) =>
    c.json({ ok: true, data: await s().wallets(actor(c)) }),
  );
  app.post("/wallets/challenge", async (c) =>
    c.json({
      ok: true,
      data: await s().challenge(actor(c), await body(c, walletChallengeInput)),
    }),
  );
  app.post("/wallets/verify", async (c) => {
    const b = await body(c, walletVerifyInput);
    return c.json({
      ok: true,
      data: await s().linkWallet(actor(c), b.challengeId, b.signature),
    });
  });
  app.post("/wallets/:id/revoke", async (c) =>
    c.json({
      ok: true,
      data: await s().revokeWallet(actor(c), id.parse(c.req.param("id"))),
    }),
  );
  app.get("/groups/:id/drafts", async (c) =>
    c.json({
      ok: true,
      data: await s().drafts(actor(c), id.parse(c.req.param("id"))),
    }),
  );
  app.post("/drafts", async (c) => {
    const b = await body(c, draftInput);
    return c.json(
      { ok: true, data: await s().createDraft(actor(c), b.groupId, b.name) },
      201,
    );
  });
  app.get("/drafts/:id", async (c) =>
    c.json({
      ok: true,
      data: await s().draft(actor(c), id.parse(c.req.param("id"))),
    }),
  );
  app.post("/drafts/:id/collaborators", async (c) =>
    c.json({
      ok: true,
      data: await s().addCollaborator(
        actor(c),
        id.parse(c.req.param("id")),
        (await body(c, z.object({ userId: id }).strict())).userId,
      ),
    }),
  );
  app.post("/drafts/:id/collaborators/remove", async (c) =>
    c.json({
      ok: true,
      data: await s().removeCollaborator(
        actor(c),
        id.parse(c.req.param("id")),
        (await body(c, z.object({ userId: id }).strict())).userId,
      ),
    }),
  );
  app.post("/drafts/:id/revisions", async (c) => {
    const b = await body(c, draftRevisionInput);
    return c.json({
      ok: true,
      data: await s().reviseDraft(
        actor(c),
        id.parse(c.req.param("id")),
        b.revision,
        b.picks,
      ),
    });
  });
  app.get("/inbox", async (c) =>
    c.json({ ok: true, data: await s().inbox(actor(c)) }),
  );
  app.get("/care/settings",async c=>c.json({ok:true,data:await support().settings(actor(c))}));
  app.patch("/care/settings",async c=>c.json({ok:true,data:await support().updateSettings(actor(c),await body(c,carePreferencesInput))}));
  app.get("/care/cases",async c=>c.json({ok:true,data:await support().cases(actor(c))}));
  app.post("/care/cases",async c=>c.json({ok:true,data:await support().create(actor(c),await body(c,careCaseInput))},201));
  app.post("/care/cases/:id/actions",async c=>c.json({ok:true,data:await support().change(actor(c),id.parse(c.req.param("id")),await body(c,careCaseAction),"reporter")}));
  app.get("/care/export",async c=>c.json({ok:true,data:await support().export(actor(c))}));
  app.get("/care/groups/:id",async c=>c.json({ok:true,data:await support().groupQueue(actor(c),id.parse(c.req.param("id")))}));
  app.post("/care/group-cases/:id/actions",async c=>c.json({ok:true,data:await support().change(actor(c),id.parse(c.req.param("id")),await body(c,careCaseAction),"host")}));
  app.get("/care/operator/pilot-funnels",async c=>c.json({ok:true,data:await support().operatorPilotFunnels(actor(c),options.activityChain)}));
  app.get("/care/operator",async c=>c.json({ok:true,data:await support().operatorQueue(actor(c))}));
  app.post("/care/operator/cases/:id/actions",async c=>c.json({ok:true,data:await support().change(actor(c),id.parse(c.req.param("id")),await body(c,careCaseAction),"operator")}));
  app.post("/care/operator/cohort",async c=>{const b=await body(c,pilotAssignmentInput);return c.json({ok:true,data:await support().assign(actor(c),b.userId,b.cohort)});});
  app.get("/parlay/drafts/:id", async (c) => {
    const service = parlay(),
      principal = actor(c),
      draftId = id.parse(c.req.param("id"));
    return c.json({
      ok: true,
      data: await service.read(principal, draftId, await readCatalog()),
    });
  });
  app.post("/parlay/drafts/:id/actions", async (c) => {
    const service = parlay(),
      principal = actor(c),
      draftId = id.parse(c.req.param("id"));
    const action = await body(c, parlayAction);
    return c.json({
      ok: true,
      data: await service.act(principal, draftId, action, await readCatalog()),
    });
  });
  app.get("/parlay/receipts", async (c) =>
    c.json({ ok: true, data: await parlay().listReceipts(actor(c)) }),
  );
  app.post("/parlay/receipts/:id/actions", async (c) =>
    c.json({
      ok: true,
      data: await parlay().receiptAction(
        actor(c),
        id.parse(c.req.param("id")),
        await body(c, parlayReceiptAction),
      ),
    }),
  );
  app.post("/inbox/:id/read", async (c) =>
    c.json({
      ok: true,
      data: await s().readInbox(actor(c), id.parse(c.req.param("id"))),
    }),
  );
  app.post("/internal/jobs/drain", async (c) => {
    const secret = options.jobSecret,
      actual = c.req.header("authorization") ?? "";
    const expected = secret ? "Bearer " + secret : "";
    if (
      !secret ||
      Buffer.byteLength(actual) !== Buffer.byteLength(expected) ||
      !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
    )
      throw new ConsumerError("FORBIDDEN", "Not authorized.");
    if (!options.drainJobs)
      throw new ConsumerError("UNAVAILABLE", "Domain job adapter not mounted.");
    return c.json({ ok: true, data: await options.drainJobs() });
  });
  app.get("/practice/discover", async (c) =>
    c.json({ ok: true, data: await p().discover(c.get("actor")) }),
  );
  app.get("/practice/groups/:id/rounds", async (c) =>
    c.json({
      ok: true,
      data: await p().list(actor(c), id.parse(c.req.param("id"))),
    }),
  );
  app.post("/practice/groups/:id/rounds", async (c) =>
    c.json(
      {
        ok: true,
        data: await p().create(
          actor(c),
          id.parse(c.req.param("id")),
          await body(c, practiceRoundInput),
        ),
      },
      201,
    ),
  );
  app.get("/practice/rounds/:id", async (c) =>
    c.json({
      ok: true,
      data: await p().get(actor(c), id.parse(c.req.param("id"))),
    }),
  );
  app.post("/practice/rounds/:id/quote", async (c) => {
    const q = await body(c, practiceQuoteInput);
    return c.json({
      ok: true,
      data: await p().quote(
        actor(c),
        id.parse(c.req.param("id")),
        q.side,
        q.stake,
      ),
    });
  });
  app.post("/practice/rounds/:id/actions", async (c) =>
    c.json({
      ok: true,
      data: await p().action(
        actor(c),
        id.parse(c.req.param("id")),
        await body(c, practiceAction),
      ),
    }),
  );
  app.get("/practice/receipts", async (c) =>
    c.json({ ok: true, data: await p().receipts(actor(c)) }),
  );
  app.get("/practice/preferences", async (c) =>
    c.json({ ok: true, data: await p().preferences(actor(c)) }),
  );
  app.patch("/practice/preferences", async (c) =>
    c.json({
      ok: true,
      data: await p().setPreferences(
        actor(c),
        (await body(c, practicePreferenceInput)).notifications,
      ),
    }),
  );
  if (options.db) mountCommunity(app, options.db, options.communityChain);
  if (options.db) mountChat(app, options.db);
  if (options.db) mountMatchdayCompetitions(app, options.db, options.matchdayChain);
  if (options.db) mountMatchdayParticipation(app, options.db, options.activityChain);
  if (options.db) mountActivity(app, options.db, options.activityChain, options.care?.analytics);
  if (options.db) mountMatchdays(
    app,
    options.db,
    footballData({ token: options.matchdayFootballToken }),
    options.matchdayChain,
  );
  if (options.db) options.mountEconomics?.(app, options.db);
  return app;
}
