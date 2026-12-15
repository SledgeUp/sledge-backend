// Host queue, operator routes, entry pauses and keeper health on embedded PostgreSQL with scripted
// chain state: every queue state and deadline policy, who may see what, retries with a note, and
// alerts once per keeper state change.
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { Hono } from "hono";
import { ZodError } from "zod";
import { Keypair, Transaction, type VersionedTransactionResponse } from "@solana/web3.js";
import { ConsumerError, type HostQueue, type KeeperHealth, type OpsQueueItem, type Principal, type SettlementRecord } from "@vertigo/consumer-contracts";
import { migrate, migrationManifest } from "../migrations";
import type { Database, Tx } from "../db";
import idl from "./solana/idl.json";
import { solanaChain, type ChainContest, type ChainPool, type ChainPosition } from "./solana/chain";
import { solanaSettlements } from "./settlements";
import { classifyFailures, solanaOpsDesk } from "./opsdesk";

const pg = new PGlite();
const adapt = (p: { query: (s: string, v?: unknown[]) => Promise<{ rows: unknown[] }>; exec: (s: string) => Promise<unknown> }): Tx => ({
  async query<T extends Record<string, unknown>>(sql: string, params?: unknown[]) {
    if (migrationManifest.some((m) => m.sql === sql)) {
      await p.exec(sql);
      return { rows: [] };
    }
    return { rows: (await p.query(sql, params)).rows as T[] };
  },
});
const db: Database = { ...adapt(pg), transaction: (fn) => pg.transaction((p) => fn(adapt(p))) };

const relayer = Keypair.generate();
const real = solanaChain({
  rpcUrl: "http://127.0.0.1:1", cluster: "devnet", programId: (idl as { address: string }).address,
  mint: Keypair.generate().publicKey.toBase58(), relayerSecret: JSON.stringify(Array.from(relayer.secretKey)), appOrigin: "http://localhost",
});
const now = Math.floor(Date.now() / 1000);
const hostWallet = Keypair.generate().publicKey.toBase58();
const pools = new Map<string, ChainPool>();
const contests = new Map<string, ChainContest>();
const positions = new Map<string, ChainPosition>();
const logs = new Map<string, string[]>();
let sent = 0;
const chain = {
  ...real,
  readPools: async (a: string[]) => a.map((x) => pools.get(x) ?? null),
  readContests: async (a: string[]) => a.map((x) => contests.get(x) ?? null),
  readPosition: async (a: string) => positions.get(a) ?? null,
  signaturesFor: async () => [],
  async send() {
    const sig = `payout-${sent++}`;
    logs.set(sig, claimedLogs);
    return sig;
  },
  async getTransaction(sig: string) {
    const l = logs.get(sig);
    if (!l) return null;
    const message = new Transaction({ feePayer: relayer.publicKey, recentBlockhash: relayer.publicKey.toBase58() }).compileMessage();
    return { slot: 1, blockTime: null, transaction: { message, signatures: [sig] }, meta: { err: null, logMessages: l } } as unknown as VersionedTransactionResponse;
  },
} as typeof real;
let relayerLow = false;
const settlements = solanaSettlements({ chain, network: "devnet" });
const operatorId = randomUUID();
const desk = solanaOpsDesk({
  chain, network: "devnet", settlements,
  relayerStatus: async () => ({ address: relayer.publicKey.toBase58(), sol: relayerLow ? 0.5 : 5, low: relayerLow }),
  options: { operatorIds: [operatorId], disputeTimeoutHours: 24, deployment: { environment: "staging", commit: "abc1234" }, intervalSeconds: 15 },
});

const owner = randomUUID();
const hostUser = randomUUID();
const member = randomUUID();
const groupId = randomUUID();
const otherGroup = randomUUID();
const ids: Record<string, string> = {};
let claimedLogs: string[] = [];

const chainPool = (over: Partial<ChainPool>): ChainPool => ({
  creator: hostWallet, resolver: hostWallet, question: "q", closeAt: now - 600, objectionSecs: 3600, resolveBy: now + 86400,
  feeBps: 0, minStake: "1", maxStake: "100", yesTotal: "6000000", noTotal: "4000000", yesPeople: 1, noPeople: 1, status: "open",
  proposed: "pending", proposedAt: 0, outcome: "pending", settlement: "pending", feesCollected: false, fee: "0", paidOut: "0",
  swept: false, createdAt: now - 7200, finalizedAt: 0, ...over,
});

async function pool(name: string, chainState: ChainPool | null, opts: { group?: string; stream?: boolean; auto?: "waiting" | "failed"; objections?: number } = {}) {
  const id = randomUUID();
  const address = Keypair.generate().publicKey.toBase58();
  ids[name] = id;
  await db.query(
    `INSERT INTO consumer.market_pools(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,close_at,confirmed_at,stream_id)
     VALUES($1,$2,$3,'solana','devnet',$4,$5,1,$6,$7,'c','s','Football','standard',now(),now(),$8)`,
    [id, opts.group ?? groupId, owner, real.programId, address, hostWallet, name, opts.stream ? randomUUID() : null],
  );
  if (opts.auto)
    await db.query("INSERT INTO consumer.market_resolutions(pool_id,rule,rule_hash,provider,status) VALUES($1,'{}','h','football-data',$2)", [id, opts.auto]);
  for (let i = 0; i < (opts.objections ?? 0); i++)
    await db.query("INSERT INTO consumer.market_receipts(id,pool_id,user_id,wallet,kind,signature) VALUES($1,$2,$3,'w','object',$4)", [randomUUID(), id, member, randomUUID()]);
  if (chainState) pools.set(address, chainState);
  return { id, address };
}

function routes(userId: string) {
  const app = new Hono<{ Variables: { actor: Principal | null } }>();
  app.use("*", async (c, next) => {
    c.set("actor", { userId, sessionId: "s" });
    await next();
  });
  // The API's error envelope (app.ts): ConsumerError → its status, zod → 400.
  const statuses: Record<string, number> = { AUTH_REQUIRED: 401, FORBIDDEN: 403, NOT_FOUND: 404, INVALID_INPUT: 400, CONFLICT: 409, UNAVAILABLE: 503 };
  app.onError((e, c) =>
    e instanceof ConsumerError
      ? c.json({ ok: false, error: e.toBody() }, statuses[e.code] as 400)
      : e instanceof ZodError
        ? c.json({ ok: false, error: { code: "INVALID_INPUT", message: e.issues[0]?.message ?? "Invalid input." } }, 400)
        : c.json({ ok: false, error: { code: "INTERNAL", message: String(e) } }, 500),
  );
  desk.mount(app as never, db);
  return async <T>(path: string, body?: unknown) => {
    const r = await app.request(path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, ...((await r.json()) as { data: T; error?: { code: string; reason?: string } }) };
  };
}

beforeAll(async () => {
  await migrate(db);
  for (const [id, name] of [[owner, "Owner"], [hostUser, "Host"], [member, "Member"], [operatorId, "Operator"]] as const)
    await db.query("INSERT INTO consumer.users(id,auth_subject,display_name) VALUES($1,$2,$3)", [id, "sub-" + id, name]);
  for (const g of [groupId, otherGroup]) await db.query("INSERT INTO consumer.groups(id,name,description,visibility) VALUES($1,'Ops QA','d','private')", [g]);
  for (const [u, role] of [[owner, "owner"], [hostUser, "host"], [member, "member"]] as const)
    await db.query("INSERT INTO consumer.memberships(group_id,user_id,role) VALUES($1,$2,$3)", [groupId, u, role]);
  await db.query("INSERT INTO consumer.wallet_links(id,user_id,namespace,network,address) VALUES($1,$2,'solana','devnet',$3)", [randomUUID(), owner, hostWallet]);
  // Streams and synthetic receipts reference rows this test doesn't need.
  await pg.exec("SET session_replication_role = replica");

  await pool("Still open", chainPool({ closeAt: now + 600 }));
  await pool("Needs my result", chainPool({}));
  await pool("Waiting for football-data", chainPool({ resolver: relayer.publicKey.toBase58() }), { auto: "waiting" });
  await pool("In the window", chainPool({ status: "proposed", proposed: "yes", proposedAt: now - 60 }));
  await pool("Disputed, creator", chainPool({ status: "disputed", proposed: "no", proposedAt: now - 3000 }), { objections: 2 });
  await pool("Disputed, auto", chainPool({ status: "disputed", proposed: "yes", proposedAt: now - 3000, resolver: relayer.publicKey.toBase58() }), { auto: "waiting", objections: 1 });
  const paying = await pool("Paying out", chainPool({ status: "final", outcome: "yes", settlement: "settled", finalizedAt: now - 30 }));
  await pool("All paid", chainPool({ status: "final", outcome: "no", settlement: "settled", finalizedAt: now - 3600, swept: true }));
  await pool("Paid long ago", chainPool({ status: "final", outcome: "no", settlement: "settled", finalizedAt: now - 30 * 86400, swept: true }));
  await pool("Stream bet", chainPool({ status: "final", outcome: "yes", settlement: "settled", finalizedAt: now - 30 }), { stream: true });
  await pool("Other group", chainPool({}), { group: otherGroup });

  // The paying pool: one payout failed three times on a program error, so it's flagged.
  const pos = Keypair.generate().publicKey;
  const ownerKey = Keypair.generate().publicKey;
  positions.set(pos.toBase58(), { address: pos.toBase58(), owner: ownerKey.toBase58(), side: "yes", stake: "6000000", rentPayer: relayer.publicKey.toBase58() });
  const entitlement = {
    resourceKind: "pool" as const, resourceId: paying.id, market: paying.address, rules: "pool:v1", position: pos.toBase58(), memberIndex: null,
    side: "yes" as const, kind: "payout" as const, recipient: ownerKey.toBase58(), expected: 10_000_000n,
  };
  for (let i = 0; i < 3; i++) await settlements.payout(db, entitlement, async () => { throw new Error("custom program error: 0x1771"); }).catch(() => undefined);
  // What the program will emit when the operator retries.
  const event = Buffer.from((idl as { events: { name: string; discriminator: number[] }[] }).events.find((e) => e.name === "Claimed")!.discriminator);
  const u64 = (n: bigint) => {
    const b = Buffer.alloc(8);
    b.writeBigUInt64LE(n);
    return b;
  };
  const data = Buffer.concat([event, Keypair.generate().publicKey.toBuffer().fill(0), ownerKey.toBuffer(), Buffer.from([0]), u64(6_000_000n), u64(10_000_000n)]);
  // The Claimed event names the pool: rebuild it with the right address.
  const fixed = Buffer.concat([event, new (await import("@solana/web3.js")).PublicKey(paying.address).toBuffer(), data.subarray(40)]);
  const id = real.program.programId.toBase58();
  claimedLogs = [`Program ${id} invoke [1]`, `Program data: ${fixed.toString("base64")}`, `Program ${id} success`];
});

describe("host queue", () => {
  it("lists what each group market needs next, with deadlines only where something happens", async () => {
    const r = await routes(hostUser)<HostQueue>(`/groups/${groupId}/host-queue`);
    expect(r.status).toBe(200);
    const byTitle = new Map(r.data.items.map((i) => [i.title, i]));
    expect([...byTitle.keys()].sort()).toEqual(
      ["All paid", "Disputed, auto", "Disputed, creator", "In the window", "Needs my result", "Paying out", "Waiting for football-data"].sort(),
    );
    expect(byTitle.get("Needs my result")).toMatchObject({ state: "needs_result", dueAction: "void_and_refund", resolver: "other", canPropose: false, delay: null });
    expect(byTitle.get("Waiting for football-data")).toMatchObject({ state: "needs_result", resolver: "sledge", delay: { reason: "waiting_for_source" } });
    expect(byTitle.get("In the window")).toMatchObject({ state: "objection_window", dueAction: "finalize", proposed: "yes" });
    expect(byTitle.get("Disputed, creator")).toMatchObject({ state: "disputed", dueAt: null, dueAction: null, objections: 2, delay: { reason: "arbiter_review" } });
    expect(byTitle.get("Disputed, creator")!.delay!.message).toBe("2 members objected. A Sledge operator will review the result.");
    const auto = byTitle.get("Disputed, auto")!;
    expect(auto).toMatchObject({ state: "disputed", dueAction: "proposal_stands", objections: 1 });
    expect(Date.parse(auto.dueAt!) - Date.parse(auto.since)).toBe(24 * 3600 * 1000);
    expect(byTitle.get("Paying out")).toMatchObject({ state: "awaiting_payout", dueAt: null, payouts: { due: 1, paid: 0, amountDue: "10000000" } });
    expect(byTitle.get("All paid")).toMatchObject({ state: "complete" });
    for (const state of ["needs_result", "objection_window", "disputed", "awaiting_payout", "complete"] as const)
      expect(r.data.counts[state]).toBe(r.data.items.filter((i) => i.state === state).length);
    // The owner's own wallet is the resolver: "you", and the result can be proposed.
    const mine = (await routes(owner)<HostQueue>(`/groups/${groupId}/host-queue`)).data.items.find((i) => i.title === "Needs my result");
    expect(mine).toMatchObject({ resolver: "you", canPropose: true });
  });

  it("keeps the deployment a market was created under in its settlement reference", async () => {
    const older = Keypair.generate().publicKey.toBase58();
    await db.query("UPDATE consumer.market_pools SET program_id=$2 WHERE id=$1", [ids["All paid"], older]);
    try {
      const items = (await routes(hostUser)<HostQueue>(`/groups/${groupId}/host-queue`)).data.items;
      expect(items.find((i) => i.title === "All paid")!.reference).toMatchObject({ deployment: older, chain: "solana", network: "devnet", rules: "pool:v1" });
      expect(items.find((i) => i.title === "In the window")!.reference.deployment).toBe(real.programId);
    } finally {
      await db.query("UPDATE consumer.market_pools SET program_id=$2 WHERE id=$1", [ids["All paid"], real.programId]);
    }
  });

  it("is for owners and hosts only", async () => {
    const r = await routes(member)(`/groups/${groupId}/host-queue`);
    expect(r.status).toBe(403);
    expect((await routes(member)(`/groups/${otherGroup}/host-queue`)).status).toBe(404);
  });
});

describe("operators", () => {
  it("refuses everyone else with OPERATOR_ONLY", async () => {
    for (const path of ["/ops/keeper", "/ops/queue", "/ops/networks/devnet/controls"]) {
      const r = await routes(owner)(path);
      expect(r.status).toBe(403);
      expect(r.error).toMatchObject({ code: "FORBIDDEN", reason: "OPERATOR_ONLY" });
    }
  });

  it("queues markets across groups, including stream bets, with their settlement records", async () => {
    const q = (await routes(operatorId)<OpsQueueItem[]>("/ops/queue")).data;
    const titles = q.map((i) => i.title);
    expect(titles).toContain("Other group");
    expect(titles).toContain("Stream bet");
    expect(titles).not.toContain("All paid");
    expect(q.find((i) => i.title === "Stream bet")!.groupName).toBe("Ops QA · stream");
    const paying = q.find((i) => i.title === "Paying out")!;
    expect(paying).toMatchObject({ failures: 3, lastError: "custom program error: 0x1771" });
    expect(paying.settlements.map((s) => s.status)).toEqual(["failed"]);
  });

  it("retries a settlement with a note, and logs who did it", async () => {
    const as = routes(operatorId);
    const record = (await as<OpsQueueItem[]>("/ops/queue")).data.find((i) => i.title === "Paying out")!.settlements[0]!;
    expect((await as(`/ops/settlements/${record.id}/retry`, { note: "" })).status).toBe(400);
    const r = await as<SettlementRecord>(`/ops/settlements/${record.id}/retry`, { note: "Program error was a stale config; retrying." });
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ status: "paid", paid: "10000000", signature: expect.stringMatching(/^payout-/) });
    const again = await as(`/ops/settlements/${record.id}/retry`, { note: "Again" });
    expect(again.status).toBe(409);
    expect((await db.query("SELECT action, note FROM consumer.ops_audit WHERE target=$1", [record.id])).rows).toHaveLength(2);
  });

  it("pauses and resumes new entries per network", async () => {
    const as = routes(operatorId);
    await desk.assertEntriesOpen(db);
    const paused = await as<{ entriesPaused: boolean; note: string }>("/ops/networks/devnet/controls", { entriesPaused: true, note: "RPC incident" });
    expect(paused.data).toMatchObject({ entriesPaused: true, note: "RPC incident" });
    const e = await desk.assertEntriesOpen(db).then(() => null, (x: unknown) => x);
    expect(e).toBeInstanceOf(ConsumerError);
    expect(e).toMatchObject({ code: "UNAVAILABLE", reason: "ENTRIES_PAUSED" });
    expect((await as("/ops/networks/base-sepolia/controls")).status).toBe(404);
    await as("/ops/networks/devnet/controls", { entriesPaused: false, note: null });
    await desk.assertEntriesOpen(db);
    expect((await db.query("SELECT action FROM consumer.ops_audit WHERE target='devnet' ORDER BY created_at")).rows.map((r) => r.action)).toEqual([
      "network.pause",
      "network.resume",
    ]);
  });
});

describe("keeper health", () => {
  it("splits failures by kind", () => {
    expect(
      classifyFailures({
        keeper: { failed: ["claim X: fetch failed", "claim Y: Simulation failed. custom program error: 0x1771", "sweep Z: weird"] },
        resolution: { failed: ["football-data 429 quota"] },
      }),
    ).toEqual({ rpc: 1, source: 1, program: 1, other: 1 });
  });

  it("reports stopped, then healthy or degraded from the run log, alerting once per change", async () => {
    const as = routes(operatorId);
    expect((await as<KeeperHealth>("/ops/keeper")).data).toMatchObject({ state: "stopped", lastRunAt: null, deployment: { environment: "staging", commit: "abc1234" } });
    expect((await db.query<{ state: string }>("SELECT state FROM consumer.ops_alerts")).rows[0]?.state).toBe("stopped");

    await desk.recordRun(db, { startedAt: new Date(), ok: true, keeper: { done: ["claim a"], failed: [] } });
    // Overdue payouts (the record above is older than its window only after 5 min) and the queue's
    // keeper_behind items decide degraded; a fresh, failure-free run is healthy.
    await db.query("UPDATE consumer.settlement_records SET status='paid'");
    await db.query("UPDATE consumer.ops_alerts SET state='stopped'");
    await desk.recordRun(db, { startedAt: new Date(), ok: true, keeper: { done: [], failed: [] } });
    expect((await db.query<{ state: string }>("SELECT state FROM consumer.ops_alerts")).rows[0]?.state).toBe("healthy");

    for (let i = 0; i < 4; i++) await desk.recordRun(db, { startedAt: new Date(), ok: true, keeper: { done: [], failed: ["claim: fetch failed"] } });
    const h = (await as<KeeperHealth>("/ops/keeper")).data;
    expect(h).toMatchObject({ state: "degraded", failures: { rpc: 4, source: 0, program: 0, other: 0 }, intervalSeconds: 15, lastDurationMs: expect.any(Number) });
    expect(h.lastSuccessAt).not.toBeNull();
    expect((await db.query<{ state: string }>("SELECT state FROM consumer.ops_alerts")).rows[0]?.state).toBe("degraded");

    relayerLow = true;
    expect((await as<KeeperHealth>("/ops/keeper")).data.relayer).toMatchObject({ low: true });
    relayerLow = false;
  });

  it("reports keeper freshness for the outside heartbeat, and sends alerts Discord and Slack both read", async () => {
    expect(await desk.pulse(db)).toMatchObject({ state: "running", intervalSeconds: 15, lastRunAt: expect.any(String), lastSuccessAt: expect.any(String) });
    // A slow but healthy run (a payout backlog) started 100 s ago and just finished: still running.
    await db.query("UPDATE consumer.keeper_runs SET started_at = now() - interval '100 seconds', finished_at = now()");
    expect((await desk.pulse(db)).state).toBe("running");
    // Nothing finished for three intervals plus a run's length: stopped, which only something outside the keeper can notice.
    await db.query("UPDATE consumer.keeper_runs SET started_at = now() - interval '4 minutes', finished_at = now() - interval '3 minutes'");
    expect((await desk.pulse(db)).state).toBe("stopped");

    const sent: { url: string; body: Record<string, string> }[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      sent.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response("ok");
    }) as typeof fetch;
    try {
      const hooked = solanaOpsDesk({
        chain, network: "devnet", settlements,
        relayerStatus: async () => ({ address: relayer.publicKey.toBase58(), sol: 5, low: false }),
        options: { operatorIds: [operatorId], deployment: { environment: "staging", commit: "abc1234" }, intervalSeconds: 15, alertWebhookUrl: "https://hooks.example/team" },
      });
      await db.query("UPDATE consumer.ops_alerts SET state='healthy'");
      // The last hour still holds four RPC failures from above: degraded, alerted once.
      await hooked.recordRun(db, { startedAt: new Date(), ok: true, keeper: { done: [], failed: [] } });
      await hooked.recordRun(db, { startedAt: new Date(), ok: true, keeper: { done: [], failed: [] } });
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe("https://hooks.example/team");
    expect(sent[0]!.body.content).toMatch(/^\[Sledge staging · devnet\] /);
    expect(sent[0]!.body.text).toBe(sent[0]!.body.content);
  });
});
