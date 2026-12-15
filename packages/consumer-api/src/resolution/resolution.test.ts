// Event resolution on embedded PostgreSQL with a stub chain and provider: rule evaluation, the
// leased resolver tick, backoff, dispute timeouts and operator arbitration.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import type { ResolutionRule } from "@vertigo/consumer-contracts";
import { createConsumerApi } from "../app";
import { migrate, migrationManifest } from "../migrations";
import type { Database, Tx } from "../db";
import type { ChainPool } from "../markets/solana/chain";
import type { FdMatch, FdStandings, FootballData } from "./football-data";
import { ProviderError } from "./football-data";
import { evaluateMatch, evaluateTable, ruleHash, ruleMatchId } from "./rules";
import { resolutionService, type ResolverChain } from "./service";

const origin = "http://127.0.0.1:3200";
const pg = new PGlite();
const adapt = (p: {
  query: (s: string, v?: unknown[]) => Promise<{ rows: unknown[] }>;
  exec: (s: string) => Promise<unknown>;
}): Tx => ({
  async query<T extends Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) {
    if (migrationManifest.some((m) => m.sql === sql)) {
      await p.exec(sql);
      return { rows: [] };
    }
    return { rows: (await p.query(sql, params)).rows as T[] };
  },
});
const db: Database = {
  ...adapt(pg),
  transaction: (fn) => pg.transaction((p) => fn(adapt(p))),
};
const api = async (
  who: string,
  path: string,
  method = "GET",
  data?: unknown,
) => {
  const r = await createConsumerApi({
    db,
    origin,
    authenticate: async () => ({ subject: who, sessionId: "s" }),
  }).request("/api/v1" + path, {
    method,
    headers: { origin, "content-type": "application/json" },
    body: method === "GET" ? undefined : JSON.stringify(data ?? {}),
  });
  return (await r.json()) as { data: { id: string } };
};

const relayer = Keypair.generate().publicKey;
const arbiter = Keypair.generate().publicKey;
const ids: Record<string, string> = {};
let group = "";

// ---- stubs
const pools = new Map<string, ChainPool>();
const sent: { ixs: TransactionInstruction[]; asArbiter: boolean }[] = [];
const fakeIx = (tag: string) =>
  new TransactionInstruction({
    programId: PublicKey.default,
    keys: [],
    data: Buffer.from(tag),
  });
const chain: ResolverChain = {
  relayer,
  arbiter,
  readPools: async (addresses) => addresses.map((a) => pools.get(a) ?? null),
  allPools: async () =>
    [...pools].map(([address, pool]) => ({ address, pool })),
  allContests: async () => [],
  propose: async (_pool, _r, outcome) => fakeIx(`propose:${outcome}`),
  memo: (text) => fakeIx(`memo:${text}`),
  arbitrate: async (_pool, outcome) => fakeIx(`arbitrate:${outcome}`),
  arbitrateContest: async () => fakeIx("arbitrate-contest"),
  send: async (ixs, opts) => {
    sent.push({ ixs, asArbiter: !!opts?.asArbiter });
    return "sig" + randomUUID().replace(/-/g, "").slice(0, 60);
  },
  explorer: (kind, v) =>
    `https://explorer.solana.com/${kind}/${v}?cluster=devnet`,
};
let standings: FdStandings = { standings: [] };
let match: FdMatch | null = null;
let failNext: ProviderError | null = null;
const provider: FootballData = {
  configured: true,
  standings: async () => {
    if (failNext) throw failNext;
    return {
      body: standings,
      fetchedAt: new Date(),
      url: "https://api.football-data.org/v4/competitions/PL/standings",
    };
  },
  match: async (_db, id) => {
    if (failNext) throw failNext;
    return {
      body: match!,
      fetchedAt: new Date(),
      url: `https://api.football-data.org/v4/matches/${id}`,
    };
  },
  upcoming: async () => [],
};
const service = () =>
  resolutionService({
    chain,
    provider,
    liveGroupId: "00000000-0000-4000-8000-000000000000",
    disputeTimeoutHours: 24,
    operatorIds: [ids.op!],
  });

const table = (positions: [number, string, number][]): FdStandings => ({
  season: { currentMatchday: 15 },
  standings: [
    {
      type: "TOTAL",
      table: positions.map(([position, tla, id]) => ({
        position,
        team: { id, name: tla + " FC", shortName: tla, tla },
        points: 40 - position,
        playedGames: 15,
      })),
    },
  ],
});
const chainPool = (over: Partial<ChainPool>): ChainPool => ({
  creator: relayer.toBase58(),
  resolver: relayer.toBase58(),
  question: "q",
  closeAt: Math.floor(Date.now() / 1000) - 120,
  objectionSecs: 1800,
  resolveBy: Math.floor(Date.now() / 1000) + 86400,
  feeBps: 0,
  minStake: "1000000",
  maxStake: "50000000",
  yesTotal: "5000000",
  noTotal: "3000000",
  yesPeople: 1,
  noPeople: 1,
  status: "open",
  proposed: "pending",
  proposedAt: 0,
  outcome: "pending",
  settlement: "pending",
  feesCollected: false,
  fee: "0",
  paidOut: "0",
  swept: false,
  createdAt: 0,
  finalizedAt: 0,
  ...over,
});
async function boundPool(
  rule: ResolutionRule,
  chainState: Partial<ChainPool> = {},
) {
  const id = randomUUID();
  const address = Keypair.generate().publicKey.toBase58();
  await db.query(
    `INSERT INTO consumer.market_pools(id,group_id,room_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,match_ref,close_at,confirmed_at)
     VALUES($1,$2,NULL,$3,'solana','devnet','prog',$4,'1',$5,'Will Arsenal top the table?','rule','football-data.org','Football','standard',NULL,now() - interval '2 minutes',now())`,
    [id, group, ids.host, address, relayer.toBase58()],
  );
  await db.transaction((tx) => service().bind(tx, id, rule));
  await db.query(
    `UPDATE consumer.market_resolutions SET next_check_at=now() - interval '1 second' WHERE pool_id=$1`,
    [id],
  );
  pools.set(address, chainPool(chainState));
  return { id, address };
}
const tableRule = (
  over: Partial<Extract<ResolutionRule, { type: "table_position" }>> = {},
): ResolutionRule => ({
  type: "table_position",
  competition: "PL",
  teamId: 57,
  team: "Arsenal",
  op: "lte",
  value: 1,
  asOf: new Date(Date.now() - 60_000).toISOString(),
  ...over,
});
const resolution = async (id: string) =>
  (
    await db.query<{
      status: string;
      outcome: string | null;
      evidence_hash: string | null;
      attempts: number;
      error: string | null;
      next_check_at: Date;
    }>(`SELECT * FROM consumer.market_resolutions WHERE pool_id=$1`, [id])
  ).rows[0]!;
const cards = async () =>
  (
    await db.query<{ body: string }>(
      `SELECT body FROM consumer.group_messages WHERE group_id=$1 AND kind='system' ORDER BY seq`,
      [group],
    )
  ).rows.map((r) => r.body);

beforeAll(async () => {
  await pg.exec("CREATE ROLE consumer_runtime");
  await migrate(db);
  for (const who of ["host", "fan", "op"])
    ids[who] = (await api(who, "/me")).data.id;
  group = (
    await api("host", "/groups", "POST", {
      name: "Title Race",
      description: "",
      visibility: "public",
    })
  ).data.id;
}, 60_000);
beforeEach(async () => {
  sent.length = 0;
  failNext = null;
  await db.query(`DELETE FROM consumer.job_leases`);
});
afterAll(() => pg.close());

describe("rules", () => {
  it("reads a table position after the rule's time", () => {
    const rule = tableRule() as Extract<
      ResolutionRule,
      { type: "table_position" }
    >;
    const data = {
      body: table([
        [1, "ARS", 57],
        [2, "MCI", 65],
      ]),
      fetchedAt: new Date(),
      url: "u",
    };
    expect(evaluateTable(rule, data, Date.now())).toMatchObject({
      outcome: "yes",
      evidence: { position: 1, team: { tla: "ARS" } },
    });
    expect(
      evaluateTable({ ...rule, teamId: 65 }, data, Date.now()).outcome,
    ).toBe("no");
    expect(
      evaluateTable(
        { ...rule, asOf: new Date(Date.now() + 60_000).toISOString() },
        data,
        Date.now(),
      ).outcome,
    ).toBe("pending");
    expect(
      evaluateTable({ ...rule, teamId: 999 }, data, Date.now()).outcome,
    ).toBe("pending");
  });
  it("settles a match on regular time and voids postponements", () => {
    const rule = {
      type: "football_match_result",
      competition: "CL",
      matchId: 9,
      home: "Arsenal",
      away: "Bayern",
      pick: "home",
      kickoff: new Date().toISOString(),
    } as const;
    const m = (status: string, score: FdMatch["score"]): FdMatch => ({
      id: 9,
      utcDate: new Date().toISOString(),
      status,
      homeTeam: { id: 1, name: "Arsenal" },
      awayTeam: { id: 2, name: "Bayern" },
      score,
    });
    const done = (s: FdMatch) =>
      evaluateMatch(rule, { body: s, fetchedAt: new Date(), url: "u" });
    expect(
      done(
        m("FINISHED", { winner: "HOME_TEAM", fullTime: { home: 2, away: 1 } }),
      ),
    ).toMatchObject({ outcome: "yes", summary: "Arsenal 2–1 Bayern" });
    expect(
      done(m("FINISHED", { winner: "DRAW", fullTime: { home: 1, away: 1 } }))
        .outcome,
    ).toBe("no");
    // Won in extra time: the rule counts regular time only (1-1), so a home pick loses.
    expect(
      done(
        m("FINISHED", {
          winner: "HOME_TEAM",
          duration: "EXTRA_TIME",
          fullTime: { home: 2, away: 1 },
          regularTime: { home: 1, away: 1 },
        }),
      ).outcome,
    ).toBe("no");
    expect(
      done(
        m("POSTPONED", { winner: null, fullTime: { home: null, away: null } }),
      ).outcome,
    ).toBe("void");
    expect(
      done(m("IN_PLAY", { winner: null, fullTime: { home: 0, away: 0 } })),
    ).toMatchObject({ outcome: "pending", retryInSec: 180 });
  });
  it("never settles on extra time, awarded, rescheduled or unfinished data", () => {
    const kickoff = new Date().toISOString();
    const rule = {
      type: "football_match_result",
      competition: "CL",
      matchId: 9,
      home: "Arsenal",
      away: "Bayern",
      pick: "home",
      kickoff,
    } as const;
    const m = (
      status: string,
      score: FdMatch["score"],
      utcDate = kickoff,
    ): FdMatch => ({
      id: 9,
      utcDate,
      status,
      homeTeam: { id: 1, name: "Arsenal" },
      awayTeam: { id: 2, name: "Bayern" },
      score,
    });
    const run = (s: FdMatch) =>
      evaluateMatch(rule, { body: s, fetchedAt: new Date(), url: "u" });
    const blank = { winner: null, fullTime: { home: null, away: null } };
    // Extra time with no regular-time score: full time would include extra time, so wait.
    expect(
      run(
        m("FINISHED", {
          winner: "HOME_TEAM",
          duration: "EXTRA_TIME",
          fullTime: { home: 2, away: 1 },
        }),
      ),
    ).toMatchObject({ outcome: "pending" });
    expect(
      run(
        m("FINISHED", {
          winner: "HOME_TEAM",
          duration: "PENALTY_SHOOTOUT",
          fullTime: { home: 5, away: 4 },
          regularTime: { home: 1, away: 1 },
        }),
      ).outcome,
    ).toBe("no");
    expect(run(m("EXTRA_TIME", blank))).toMatchObject({ retryInSec: 180 });
    expect(run(m("PENALTY_SHOOTOUT", blank))).toMatchObject({
      retryInSec: 180,
    });
    expect(
      run(
        m("AWARDED", { winner: "HOME_TEAM", fullTime: { home: 3, away: 0 } }),
      ),
    ).toMatchObject({
      outcome: "pending",
    });
    expect(run(m("SUSPENDED", blank)).outcome).toBe("pending");
    expect(run(m("CANCELLED", blank)).outcome).toBe("void");
    expect(run(m("FINISHED", blank)).outcome).toBe("pending");
    // The provider moved the fixture by two days: a different event, so the market voids.
    const moved = new Date(Date.parse(kickoff) + 2 * 86_400_000).toISOString();
    expect(
      run(
        m(
          "FINISHED",
          { winner: "HOME_TEAM", fullTime: { home: 2, away: 1 } },
          moved,
        ),
      ),
    ).toMatchObject({ outcome: "void", summary: "Match rescheduled" });
    // A small kickoff shift (delay, time-zone fix) still settles.
    const late = new Date(Date.parse(kickoff) + 30 * 60_000).toISOString();
    expect(
      run(
        m(
          "FINISHED",
          { winner: "HOME_TEAM", fullTime: { home: 2, away: 1 } },
          late,
        ),
      ).outcome,
    ).toBe("yes");
  });
  it("hashes rules stably into a u64 commitment", () => {
    const a = tableRule({ asOf: "2026-12-08T18:00:00.000Z" });
    const b = { ...a } as ResolutionRule;
    expect(ruleHash(a)).toBe(ruleHash(b));
    expect(ruleMatchId(a)).toBeLessThan(2n ** 64n);
    expect(
      ruleHash(tableRule({ asOf: "2026-12-08T18:00:00.000Z", value: 4 })),
    ).not.toBe(ruleHash(a));
  });
});

describe("resolver tick", () => {
  it("proposes once with an evidence memo and posts the result in chat", async () => {
    standings = table([
      [1, "ARS", 57],
      [2, "MCI", 65],
    ]);
    const p = await boundPool(tableRule());
    const r = await service().tick(db);
    expect(r.failed).toEqual([]);
    expect(r.done).toEqual([`propose ${p.address.slice(0, 8)} yes`]);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.ixs.map((ix) => ix.data.toString().split(":")[0])).toEqual([
      "propose",
      "memo",
    ]);
    const row = await resolution(p.id);
    expect(row).toMatchObject({ status: "proposed", outcome: "yes" });
    expect(sent[0]!.ixs[1]!.data.toString()).toBe(
      `memo:sledge:evidence:sha256:${row.evidence_hash}`,
    );
    expect((await cards()).at(-1)).toMatch(
      /^Sledge resolver proposed YES: ARS 1st on 39 pts after 15 games \(football-data\.org\)/,
    );
    // Already proposed: the next tick leaves it alone.
    pools.set(p.address, {
      ...pools.get(p.address)!,
      status: "proposed",
      proposed: "yes",
      proposedAt: Math.floor(Date.now() / 1000),
    });
    await db.query(`DELETE FROM consumer.job_leases`);
    sent.length = 0;
    expect((await service().tick(db)).done).toEqual([]);
    expect(sent).toHaveLength(0);
  });

  it("runs one tick at a time under the lease", async () => {
    const first = await service().tick(db);
    const second = await service().tick(db);
    expect(first.skipped).toBe(false);
    expect(second.skipped).toBe(true);
  });

  it("waits while the match is in play and backs off on provider errors", async () => {
    match = {
      id: 77,
      utcDate: new Date(Date.now() - 3600_000).toISOString(),
      status: "IN_PLAY",
      homeTeam: { id: 1, name: "Arsenal" },
      awayTeam: { id: 2, name: "Bayern" },
      score: { winner: null, fullTime: { home: 1, away: 0 } },
    };
    const rule: ResolutionRule = {
      type: "football_match_result",
      competition: "CL",
      matchId: 77,
      home: "Arsenal",
      away: "Bayern",
      pick: "home",
      kickoff: match.utcDate,
    };
    const p = await boundPool(rule);
    await service().tick(db);
    expect(sent).toHaveLength(0);
    let row = await resolution(p.id);
    expect(row.status).toBe("waiting");
    expect(row.next_check_at.getTime()).toBeGreaterThan(Date.now() + 150_000);
    await db.query(
      `UPDATE consumer.market_resolutions SET next_check_at=now() - interval '1 second' WHERE pool_id=$1`,
      [p.id],
    );
    await db.query(`DELETE FROM consumer.job_leases`);
    failNext = new ProviderError("football-data.org rate limit reached.", 60);
    await service().tick(db);
    row = await resolution(p.id);
    expect(row).toMatchObject({
      status: "failed",
      attempts: 1,
      error: "football-data.org rate limit reached.",
    });
    // A failed row is retried once due, and resolves when the match ends.
    failNext = null;
    match = {
      ...match,
      status: "FINISHED",
      score: { winner: "HOME_TEAM", fullTime: { home: 2, away: 0 } },
    };
    await db.query(
      `UPDATE consumer.market_resolutions SET next_check_at=now() - interval '1 second' WHERE pool_id=$1`,
      [p.id],
    );
    await db.query(`DELETE FROM consumer.job_leases`);
    expect((await service().tick(db)).done).toEqual([
      `propose ${p.address.slice(0, 8)} yes`,
    ]);
  });

  it("refuses pools whose on-chain resolver is not Sledge", async () => {
    standings = table([[1, "ARS", 57]]);
    const p = await boundPool(tableRule(), {
      resolver: Keypair.generate().publicKey.toBase58(),
    });
    await service().tick(db);
    expect(sent).toHaveLength(0);
    expect(await resolution(p.id)).toMatchObject({
      status: "failed",
      error: "The Sledge resolver is not this pool's resolver.",
    });
  });
  it("never proposes on a rule that changed after the pool was created", async () => {
    standings = table([[1, "ARS", 57]]);
    const p = await boundPool(tableRule());
    await db.query(
      `UPDATE consumer.market_resolutions SET rule=jsonb_set(rule,'{value}','4') WHERE pool_id=$1`,
      [p.id],
    );
    await service().tick(db);
    expect(sent).toHaveLength(0);
    expect(await resolution(p.id)).toMatchObject({ status: "failed" });
    expect((await resolution(p.id)).error).toMatch(/no longer matches/);
  });
});

describe("disputes", () => {
  it("keeps the evidence-backed result when a dispute times out", async () => {
    standings = table([[1, "ARS", 57]]);
    const p = await boundPool(tableRule());
    await service().tick(db);
    await db.transaction((tx) =>
      service().recordObjection(
        tx,
        { poolId: p.id, groupId: group, roomId: null },
        ids.fan!,
        "Fan",
        "wrong-result: they were second",
        "objsig1",
      ),
    );
    expect((await cards()).at(-1)).toBe(
      "Fan objected to the proposed result: the result is wrong (they were second). The Sledge arbiter will decide.",
    );
    // 25 hours later the pool is still disputed.
    await db.query(
      `UPDATE consumer.resolution_events SET created_at=now() - interval '25 hours' WHERE pool_id=$1 AND kind='objected'`,
      [p.id],
    );
    pools.set(p.address, {
      ...pools.get(p.address)!,
      status: "disputed",
      proposed: "yes",
      proposedAt: Math.floor(Date.now() / 1000) - 26 * 3600,
    });
    await db.query(`DELETE FROM consumer.job_leases`);
    sent.length = 0;
    const r = await service().tick(db);
    expect(r.done).toContain(`timeout ${p.address.slice(0, 8)} yes`);
    expect(sent).toEqual([{ ixs: [expect.anything()], asArbiter: true }]);
    expect(sent[0]!.ixs[0]!.data.toString()).toBe("arbitrate:yes");
    expect((await cards()).at(-1)).toBe(
      "No arbiter decision within 24 h, so the evidence-backed result YES stands.",
    );
    pools.delete(p.address);
  });

  it("lets only operators list and decide disputes", async () => {
    standings = table([[2, "ARS", 57]]);
    const p = await boundPool(tableRule());
    await service().tick(db);
    pools.set(p.address, {
      ...pools.get(p.address)!,
      status: "disputed",
      proposed: "no",
      proposedAt: Math.floor(Date.now() / 1000) - 60,
    });
    await expect(service().disputes(db, ids.fan!)).rejects.toThrow(
      "Platform operator access is required.",
    );
    const list = await service().disputes(db, ids.op!);
    const item = list.find((d) => d.id === p.id)!;
    expect(item).toMatchObject({
      kind: "pool",
      state: "disputed",
      proposed: "no",
      auto: true,
      groupName: "Title Race",
    });
    expect(item.resolution?.evidenceHash).toMatch(/^[0-9a-f]{64}$/);
    await expect(
      service().arbitratePool(db, ids.fan!, p.id, "yes", "Checked the table"),
    ).rejects.toThrow("operator");
    sent.length = 0;
    const out = await service().arbitratePool(
      db,
      ids.op!,
      p.id,
      "void",
      "Table was corrected after the read",
    );
    expect(out.explorerUrl).toMatch(/explorer\.solana\.com\/tx\//);
    expect(sent[0]).toMatchObject({ asArbiter: true });
    expect((await cards()).at(-1)).toBe(
      "Sledge arbiter decided VOID: Table was corrected after the read",
    );
    const v = await service().view(db, p.id);
    expect(v.events.map((e) => e.kind)).toEqual(["proposed", "decided"]);
  });
});
