// Engineer A C1/C2 evidence: economics through the real Hono routes on embedded PostgreSQL,
// with B's access ports and migration runner. Auth is injected by the test only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { createConsumerApi } from "./app";
import { migrate, migrationManifest } from "./migrations";
import { economics, overtimeVenue } from "./economics";
import type { Database, Tx } from "./db";

const origin = "http://127.0.0.1:3200";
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
const venue = overtimeVenue({
  fetch: (async () =>
    new Response(JSON.stringify({ 1: { id: 1, sport: "Cricket", label: "IPL" }, 2: { id: 2, sport: "Soccer", label: "EPL" }, 3: { id: 3, sport: "Hockey", label: "NHL" } }), {
      status: 200,
    })) as typeof fetch,
});
const econ = economics({ grantEpoch: 1, venue });
const appFor = (subject: string | null) =>
  createConsumerApi({
    db,
    origin,
    authenticate: async () => (subject ? { subject, sessionId: "s" } : null),
    jobSecret: "job-secret",
    mountEconomics: (a, d) => { econ.mountVenue(a); econ.mount(a, d); },
    drainJobs: () => econ.drain(db),
  });
async function api(who: string | null, path: string, method = "GET", data?: unknown) {
  const r = await appFor(who).request("/api/v1" + path, {
    method,
    headers: { origin, "content-type": "application/json", ...(path.startsWith("/internal") ? { authorization: "Bearer job-secret" } : {}) },
    body: method === "GET" ? undefined : JSON.stringify(data ?? {}),
  });
  return { status: r.status, ...(await r.json()) };
}
async function ok(who: string | null, path: string, method = "GET", data?: unknown) {
  const r = await api(who, path, method, data);
  expect(r.ok, `${method} ${path}: ${JSON.stringify(r.error)}`).toBe(true);
  return r.data;
}
const U = (n: number) => (BigInt(n) * 1_000_000n).toString();
const later = (ms: number) => new Date(Date.now() + ms).toISOString();
let seq = 0;
const key = () => "key-" + ++seq + "-" + Date.now();
const balance = async (who: string) => (await ok(who, "/economics/balance")).available as string;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const people = ["host", "arjun", "priya", "rohan", "sam", "maya", "reviewer", "asha", "bilal", "chen"];
const ids: Record<string, string> = {};
let groupId = "";

function poolTerms(over: Record<string, unknown> = {}) {
  return {
    question: { title: "Will the home side score 180+?", criteria: "Official total of at least 180.", source: "Official scorecard" },
    category: "Cricket",
    roomId: null,
    feeBps: 0,
    creatorShareBps: 0,
    minParticipantsPerSide: 1,
    minStake: U(1),
    maxStake: U(100),
    closeAt: later(1500),
    determinationAt: later(3_600_000),
    resolverId: null,
    reviewerId: ids.reviewer,
    objectionMinutes: 60,
    reviewMinutes: 60,
    ...over,
  };
}
async function waitClosed(path: string) {
  for (let i = 0; i < 40; i++) {
    if ((await ok("host", path)).state !== "open") return;
    await sleep(100);
  }
  throw new Error("still open");
}

beforeAll(async () => {
  await pg.exec("CREATE ROLE consumer_runtime");
  await migrate(db);
  await migrate(db); // repeatable, checksummed
  for (const p of people) ids[p] = (await ok(p, "/me")).id;
  groupId = (await ok("host", "/groups", "POST", { name: "Weekend XI", visibility: "private" })).id;
  for (const p of people.slice(1)) {
    const invite = await ok("host", `/groups/${groupId}/invites`, "POST", { maxUses: 1, hours: 24 });
    await ok(p, `/invites/${invite.token}/accept`, "POST");
  }
  for (const p of people) await ok(p, "/economics/grant", "POST");
}, 60_000);
afterAll(async () => {
  await pg.close();
});

describe("ledger and funding", () => {
  it("grants 1,000 credits exactly once per account and epoch", async () => {
    expect(await balance("arjun")).toBe(U(1000));
    await ok("arjun", "/economics/grant", "POST");
    expect(await balance("arjun")).toBe(U(1000));
    const receipts = await ok("arjun", "/economics/receipts");
    expect(receipts.filter((r: any) => r.kind === "grant")).toHaveLength(1);
    expect((await econ.reconcile(db)).ok).toBe(true);
  });
  it("keeps outsiders out of group economics", async () => {
    await ok("outsider", "/me");
    const r = await api("outsider", `/groups/${groupId}/native-pools`);
    expect([403, 404]).toContain(r.status);
  });
});

describe("native pools", () => {
  it("settles B's Pavilion example (C0 P01) exactly, with idempotent stakes and the review path", async () => {
    const pool = await ok("host", `/groups/${groupId}/native-pools`, "POST", poolTerms());
    expect(pool.state).toBe("open");
    expect(pool.termsDigest).toMatch(/^[0-9a-f]{64}$/);
    const stake = (who: string, side: "yes" | "no", n: number, k = key()) =>
      api(who, `/native-pools/${pool.id}/stake`, "POST", { side, stake: U(n), idempotencyKey: k });
    expect((await stake("host", "yes", 5)).status).toBe(403); // resolver cannot hold a position
    const below = await api("arjun", `/native-pools/${pool.id}/stake`, "POST", { side: "yes", stake: "500000", idempotencyKey: key() });
    expect(below.status).toBe(400); // under the pool's 1-credit minimum
    const k1 = key();
    expect((await stake("arjun", "yes", 30, k1)).ok).toBe(true);
    expect((await stake("arjun", "yes", 30, k1)).ok).toBe(true); // replay: same receipt, no second debit
    expect((await stake("arjun", "no", 30, k1)).status).toBe(409); // same key, different params
    await stake("priya", "no", 25);
    await stake("rohan", "yes", 18);
    await stake("sam", "no", 15);
    const q = await ok("maya", `/native-pools/${pool.id}/quote`, "POST", { side: "yes", stake: U(12) });
    expect(q.estimatedGross).toBe(U(20)); // C0 E01
    await stake("maya", "yes", 12);
    expect(await balance("arjun")).toBe(U(970));
    await waitClosed(`/native-pools/${pool.id}`);
    expect((await stake("rohan", "yes", 1)).status).toBe(410);
    expect((await api("arjun", `/native-pools/${pool.id}/actions`, "POST", { type: "propose", outcomes: ["yes"], evidence: "Scorecard says 184." })).status).toBe(403);
    await ok("host", `/native-pools/${pool.id}/actions`, "POST", { type: "propose", outcomes: ["yes"], evidence: "Scorecard says 184." });
    await ok("priya", `/native-pools/${pool.id}/actions`, "POST", { type: "object", reason: "The scorecard was revised." });
    expect((await api("arjun", `/native-pools/${pool.id}/actions`, "POST", { type: "review", decision: "uphold", evidence: "Checked." })).status).toBe(403);
    const settled = await ok("reviewer", `/native-pools/${pool.id}/actions`, "POST", { type: "review", decision: "uphold", evidence: "Official scorecard confirms 184." });
    expect(settled.state).toBe("settled");
    expect(settled.settlement.positions.map((p: any) => [p.ownerId, p.gross])).toEqual([
      [ids.arjun, U(50)],
      [ids.priya, "0"],
      [ids.rohan, U(30)],
      [ids.sam, "0"],
      [ids.maya, U(20)],
    ]);
    expect([await balance("arjun"), await balance("rohan"), await balance("maya"), await balance("priya"), await balance("sam")]).toEqual([
      U(1020),
      U(1012),
      U(1008),
      U(975),
      U(985),
    ]);
    expect((await ok("maya", `/native-pools/${pool.id}`)).myResult).toMatchObject({ stake: U(12), gross: U(20), net: U(8), result: "won" });
    expect((await econ.reconcile(db)).ok).toBe(true);
  });

  it("refunds a one-sided pool through the job drain after the objection window", async () => {
    const before = await balance("asha");
    const pool = await ok("host", `/groups/${groupId}/native-pools`, "POST", poolTerms());
    await ok("asha", `/native-pools/${pool.id}/stake`, "POST", { side: "yes", stake: U(10), idempotencyKey: key() });
    await ok("bilal", `/native-pools/${pool.id}/stake`, "POST", { side: "yes", stake: U(5), idempotencyKey: key() });
    await waitClosed(`/native-pools/${pool.id}`);
    await ok("host", `/native-pools/${pool.id}/actions`, "POST", { type: "propose", outcomes: ["yes"], evidence: "Home side won." });
    // Simulate the objection window elapsing; the drain must finalize and settle exactly once.
    await pg.query(`UPDATE consumer.native_pools SET proposal=jsonb_set(proposal,'{objectionUntil}',to_jsonb((now()-interval '1 second')::text)) WHERE id=$1`, [pool.id]);
    const drained = await ok(null, "/internal/jobs/drain", "POST");
    expect(drained.done).toContain(`native_pools:${pool.id}:finalize`);
    expect(drained.reconciliation.ok).toBe(true);
    const after = await ok("asha", `/native-pools/${pool.id}`);
    expect(after.state).toBe("refunded");
    expect(after.settlement.reason).toBe("one_sided");
    expect(await balance("asha")).toBe(before);
    const again = await ok(null, "/internal/jobs/drain", "POST");
    expect(again.done.filter((d: string) => d.includes(pool.id))).toEqual([]);
  });

  it("voids and refunds when the reviewer rejects a disputed result", async () => {
    const pool = await ok("host", `/groups/${groupId}/native-pools`, "POST", poolTerms());
    await ok("asha", `/native-pools/${pool.id}/stake`, "POST", { side: "yes", stake: U(7), idempotencyKey: key() });
    await ok("bilal", `/native-pools/${pool.id}/stake`, "POST", { side: "no", stake: U(3), idempotencyKey: key() });
    const before = [await balance("asha"), await balance("bilal")];
    await waitClosed(`/native-pools/${pool.id}`);
    await ok("host", `/native-pools/${pool.id}/actions`, "POST", { type: "propose", outcomes: ["no"], evidence: "Rain stopped play." });
    await ok("asha", `/native-pools/${pool.id}/actions`, "POST", { type: "object", reason: "Match was abandoned, not lost." });
    const done = await ok("reviewer", `/native-pools/${pool.id}/actions`, "POST", { type: "review", decision: "void", evidence: "Abandoned per rules." });
    expect(done.state).toBe("refunded");
    expect([await balance("asha"), await balance("bilal")]).toEqual([(BigInt(before[0]!) + BigInt(U(7))).toString(), (BigInt(before[1]!) + BigInt(U(3))).toString()]);
  });
});

describe("competitions", () => {
  it("team contest: tied teams split the pot, each team split by its frozen shares", async () => {
    const team = async (leader: string, name: string, mate: string) => {
      const { id } = await ok(leader, `/groups/${groupId}/teams`, "POST", { name });
      const version = (await ok(mate, `/groups/${groupId}`)).teams.find((t: any) => t.id === id).version;
      await ok(mate, `/teams/${id}/members`, "POST", { userId: ids[mate], version });
      return { id, version: (await ok(leader, `/groups/${groupId}`)).teams.find((t: any) => t.id === id).version as number };
    };
    const blue = await team("maya", "Blue XI", "rohan");
    const red = await team("arjun", "Red XI", "sam");
    const contest = await ok("host", `/groups/${groupId}/contests`, "POST", {
      title: "Weekend XI",
      category: "Cricket",
      questions: [
        { title: "India win?", criteria: "Official result.", source: "Scorecard" },
        { title: "Kohli 50+?", criteria: "Official runs.", source: "Scorecard" },
        { title: "Over 300 total?", criteria: "First innings total.", source: "Scorecard" },
      ],
      format: "team",
      entryFee: U(100),
      sponsor: "0",
      feeBps: 0,
      creatorShareBps: 0,
      minEntries: 2,
      closeAt: later(1500),
      determinationAt: later(3_600_000),
      resolverId: null,
      reviewerId: ids.reviewer,
      objectionMinutes: 60,
      reviewMinutes: 60,
    });
    const enter = (who: string, t: { id: string; version: number }, label: string, answers: string[]) =>
      ok(who, `/contests/${contest.id}/entries`, "POST", { teamId: t.id, teamVersion: t.version, label, answers, idempotencyKey: key() });
    const blueView = await enter("maya", blue, "Blue XI", ["yes", "yes", "no"]);
    const blueEntry = blueView.entries.find((e: any) => e.label === "Blue XI");
    expect(blueEntry.status).toBe("assembling"); // Rohan has not funded yet
    expect((await ok("arjun", `/contests/${contest.id}`)).entries.find((e: any) => e.label === "Blue XI").answers).toBeNull();
    await ok("rohan", `/contest-entries/${blueEntry.id}/fund`, "POST", { idempotencyKey: key() });
    const redView = await enter("arjun", red, "Red XI", ["yes", "yes", "no"]);
    await ok("sam", `/contest-entries/${redView.entries.find((e: any) => e.label === "Red XI").id}/fund`, "POST", { idempotencyKey: key() });
    const before = Object.fromEntries(await Promise.all(["maya", "rohan", "arjun", "sam"].map(async (p) => [p, BigInt(await balance(p))])));
    await waitClosed(`/contests/${contest.id}`);
    await ok("host", `/contests/${contest.id}/actions`, "POST", { type: "propose", outcomes: ["yes", "yes", "no"], evidence: "Official scorecard." });
    await pg.query(`UPDATE consumer.native_contests SET proposal=jsonb_set(proposal,'{objectionUntil}',to_jsonb((now()-interval '1 second')::text)) WHERE id=$1`, [contest.id]);
    await ok(null, "/internal/jobs/drain", "POST");
    const done = await ok("maya", `/contests/${contest.id}`);
    expect(done.state).toBe("settled");
    expect(done.settlement.standings.map((s: any) => [s.label, s.score, s.rank, s.prize])).toEqual([
      ["Blue XI", 3, 1, U(100)],
      ["Red XI", 3, 1, U(100)],
    ]);
    // Each paid 50 of a 100 entry; the tied teams split 200 back, 50/50 inside each team.
    for (const p of ["maya", "rohan", "arjun", "sam"]) expect(BigInt(await balance(p)) - before[p]).toBe(BigInt(U(50)));
    expect((await econ.reconcile(db)).ok).toBe(true);
  });

  it("sponsored free contest: three-way tie sends one micro-credit to rounding (C0 C06)", async () => {
    const hostBefore = BigInt(await balance("host"));
    const contest = await ok("host", `/groups/${groupId}/contests`, "POST", {
      title: "Free picks",
      category: "Football",
      questions: [
        { title: "Home win?", criteria: "Full-time result.", source: "League site" },
        { title: "Both score?", criteria: "Each side scores.", source: "League site" },
        { title: "Over 2.5?", criteria: "Three or more goals.", source: "League site" },
      ],
      format: "individual",
      entryFee: "0",
      sponsor: U(100),
      feeBps: 0,
      creatorShareBps: 0,
      minEntries: 1,
      closeAt: later(1500),
      determinationAt: later(3_600_000),
      resolverId: null,
      reviewerId: null,
      objectionMinutes: 60,
      reviewMinutes: 60,
    });
    expect(BigInt(await balance("host"))).toBe(hostBefore - BigInt(U(100)));
    const before = Object.fromEntries(await Promise.all(["asha", "bilal", "chen"].map(async (p) => [p, BigInt(await balance(p))])));
    for (const p of ["asha", "bilal", "chen"])
      await ok(p, `/contests/${contest.id}/entries`, "POST", { teamId: null, teamVersion: null, label: p, answers: ["yes", "yes", "no"], idempotencyKey: key() });
    expect((await api("asha", `/contests/${contest.id}/entries`, "POST", { teamId: null, teamVersion: null, label: "again", answers: ["no", "no", "no"], idempotencyKey: key() })).status).toBe(409);
    await waitClosed(`/contests/${contest.id}`);
    await ok("host", `/contests/${contest.id}/actions`, "POST", { type: "propose", outcomes: ["yes", "yes", "no"], evidence: "League site." });
    await pg.query(`UPDATE consumer.native_contests SET proposal=jsonb_set(proposal,'{objectionUntil}',to_jsonb((now()-interval '1 second')::text)) WHERE id=$1`, [contest.id]);
    await ok(null, "/internal/jobs/drain", "POST");
    const done = await ok("asha", `/contests/${contest.id}`);
    expect(done.settlement.rounding).toBe("1");
    for (const p of ["asha", "bilal", "chen"]) expect(BigInt(await balance(p)) - before[p]).toBe(33_333_333n);
    expect((await econ.reconcile(db)).ok).toBe(true);
  });

  it("cancels below minimum entries, refunding entry fees and the sponsor (C0 C04)", async () => {
    const hostBefore = BigInt(await balance("host"));
    const ashaBefore = BigInt(await balance("asha"));
    const contest = await ok("host", `/groups/${groupId}/contests`, "POST", {
      title: "Too few",
      category: "Cricket",
      questions: [
        { title: "Q1?", criteria: "Official.", source: "Scorecard" },
        { title: "Q2?", criteria: "Official.", source: "Scorecard" },
      ],
      format: "individual",
      entryFee: U(100),
      sponsor: U(50),
      feeBps: 0,
      creatorShareBps: 0,
      minEntries: 3,
      closeAt: later(1500),
      determinationAt: later(3_600_000),
      resolverId: null,
      reviewerId: null,
      objectionMinutes: 60,
      reviewMinutes: 60,
    });
    await ok("asha", `/contests/${contest.id}/entries`, "POST", { teamId: null, teamVersion: null, label: "Asha", answers: ["yes", "no"], idempotencyKey: key() });
    await waitClosed(`/contests/${contest.id}`);
    await ok("host", `/contests/${contest.id}/actions`, "POST", { type: "propose", outcomes: ["yes", "no"], evidence: "Scorecard." });
    await pg.query(`UPDATE consumer.native_contests SET proposal=jsonb_set(proposal,'{objectionUntil}',to_jsonb((now()-interval '1 second')::text)) WHERE id=$1`, [contest.id]);
    await ok(null, "/internal/jobs/drain", "POST");
    const done = await ok("asha", `/contests/${contest.id}`);
    expect(done.state).toBe("refunded");
    expect(done.settlement.reason).toBe("minimum_entries_not_met");
    expect(BigInt(await balance("asha"))).toBe(ashaBefore);
    expect(BigInt(await balance("host"))).toBe(hostBefore);
  });
});

describe("venue and reconciliation", () => {
  it("reports Overtime honestly: leagues only, execution disabled until the C3 gate", async () => {
    const v = await ok("host", "/economics/venue");
    expect(v).toMatchObject({ venue: "overtime-v2", chain: "base", catalog: "leagues-only", execution: "disabled" });
    expect(v.leagues.map((l: any) => l.sport).sort()).toEqual(["Cricket", "Soccer"]);
  });
  it("ends with a zero-mismatch ledger", async () => {
    const r = await econ.reconcile(db);
    expect(r).toMatchObject({ unbalancedJournals: 0, balanceDrift: 0, illegalNegatives: 0, settledPotsNotEmpty: 0, sumOfAllBalances: "0", ok: true });
  });
});
