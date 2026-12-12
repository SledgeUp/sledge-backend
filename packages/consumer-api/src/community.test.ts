import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { createConsumerApi } from "./app";
import { migrate, migrationManifest } from "./migrations";
import type { Database, Tx } from "./db";
import type { CommunityChain } from "./community";
import type {
  CommunityDirectory,
  CommunityPreview,
  MatchdayTemplate,
  PredictionStats,
} from "@vertigo/consumer-contracts";

const pg = new PGlite();
const adapter = (p: Pick<PGlite, "query" | "exec">): Tx => ({
  async query<T extends Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) {
    if (migrationManifest.some((m) => m.sql === sql)) {
      await p.exec(sql);
      return { rows: [] };
    }
    return { rows: (await p.query<T>(sql, params)).rows };
  },
});
const db: Database = {
  ...adapter(pg),
  transaction: (fn) => pg.transaction((p) => fn(adapter(p))),
};
const poolStates = new Map<
  string,
  Awaited<ReturnType<CommunityChain["readPools"]>>[number]
>();
const contests = new Map<
  string,
  Awaited<ReturnType<CommunityChain["readContests"]>>[number]
>();
const entries = new Map<
  string,
  Awaited<ReturnType<CommunityChain["readEntryAccounts"]>>[number]
>();
const chain: CommunityChain = {
  cluster: "devnet",
  programId: "prog",
  readPools: async (addresses) =>
    addresses.map((a) => poolStates.get(a) ?? null),
  readContests: async (addresses) =>
    addresses.map((a) => contests.get(a) ?? null),
  readEntryAccounts: async (addresses) =>
    addresses.map((a) => entries.get(a) ?? null),
};
const origin = "http://127.0.0.1:3200";
const call = (
  who: string | null,
  path: string,
  method = "GET",
  body?: unknown,
) =>
  createConsumerApi({
    db,
    origin,
    communityChain: chain,
    authenticate: async () => (who ? { subject: who, sessionId: who } : null),
  }).request("/api/v1" + path, {
    method,
    headers: { origin, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
async function ok<T = any>(
  who: string | null,
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const res = await call(who, path, method, body),
    b = await res.json();
  expect(res.status, b.error?.message).toBeLessThan(300);
  return b.data;
}
beforeAll(async () => {
  await pg.exec("CREATE ROLE consumer_runtime");
  await migrate(db);
  await migrate(db);
}, 30000);
afterAll(async () => pg.close());
const host = "community-host",
  friend = "community-friend",
  stranger = "community-stranger";
let publicId: string, privateId: string, uid: string, fid: string;
const future = new Date(Date.now() + 3 * 86400000);
const past = new Date(Date.now() - 86400000);
async function pool(
  groupId: string,
  category: string,
  outcome: "yes" | "no" | "void" | "pending",
  opts: {
    confirmed?: boolean;
    cluster?: string;
    status?: "open" | "final" | "proposed";
  } = {},
) {
  const id = randomUUID(),
    date = opts.status === "open" ? future : past;
  await db.query(
    `INSERT INTO consumer.market_pools(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,close_at,confirmed_at)
    VALUES($1,$2,$3,'solana',$4,'prog',$1::uuid::text,1,'wallet','Will the team win?','Official result','Official source',$5,'standard',$6,$7)`,
    [
      id,
      groupId,
      uid,
      opts.cluster ?? "devnet",
      category,
      date,
      opts.confirmed === false ? null : new Date(),
    ],
  );
  poolStates.set(id, {
    status: opts.status ?? "final",
    outcome,
    closeAt: Math.floor(date.getTime() / 1000),
  });
  return id;
}
async function stake(
  poolId: string,
  userId: string,
  side: "yes" | "no",
  at = new Date(),
) {
  await db.query(
    `INSERT INTO consumer.market_receipts(id,pool_id,user_id,wallet,kind,side,amount,signature,created_at)
  VALUES($1,$2,$3,'wallet','stake',$4,5000000,$1::uuid::text,$5)`,
    [randomUUID(), poolId, userId, side, at],
  );
}

describe("community growth API", () => {
  it("safe searchable directory and previews show only public or member content", async () => {
    uid = (await ok(host, "/me")).id;
    fid = (await ok(friend, "/me")).id;
    publicId = (
      await ok(host, "/groups", "POST", {
        name: "Football Social",
        visibility: "public",
      })
    ).id;
    privateId = (
      await ok(host, "/groups", "POST", {
        name: "Private Cricket",
        visibility: "private",
      })
    ).id;
    await ok(friend, "/groups/" + publicId + "/join", "POST", {});
    const a = await pool(publicId, "Football", "pending", { status: "open" });
    const b = await pool(privateId, "Cricket", "pending", { status: "open" });
    await pool(publicId, "Football", "pending", {
      status: "open",
      confirmed: false,
    });
    await pool(publicId, "Football", "pending", {
      status: "open",
      cluster: "localnet",
    });
    await stake(a, uid, "yes");
    await stake(a, fid, "no");
    await stake(b, uid, "yes");
    await ok(host, "/groups/" + publicId + "/matchdays", "POST", {
      name: "Derby day",
      description: "",
      sport: "football",
      startsAt: future.toISOString(),
      score: null,
      parlayIds: [],
    });
    const directory = await ok<CommunityDirectory>(
      null,
      "/community/groups?q=social&category=Football",
    );
    expect(directory.groups).toMatchObject([
      {
        id: publicId,
        members: 2,
        activity7d: 2,
        openPools: 1,
        nextMatchday: { name: "Derby day" },
        role: null,
      },
    ]);
    expect(
      (
        await ok<CommunityDirectory>(
          stranger,
          "/community/groups?category=Cricket",
        )
      ).groups,
    ).toEqual([]);
    expect(
      (
        await ok<CommunityDirectory>(host, "/community/groups?scope=mine")
      ).groups
        .map((g) => g.id)
        .sort(),
    ).toEqual([publicId, privateId].sort());
    expect((await call(null, "/community/groups?scope=mine")).status).toBe(401);
    expect((await call(null, "/community/groups/" + privateId)).status).toBe(
      404,
    );
    expect(
      (await call(stranger, "/community/groups/" + privateId)).status,
    ).toBe(404);
    const preview = await ok<CommunityPreview>(
      null,
      "/community/groups/" + publicId,
    );
    expect(preview.pools.map((p) => p.address)).toEqual([a]);
    expect(preview.matchdays).toMatchObject([{ name: "Derby day" }]);
    expect(JSON.stringify(preview)).not.toContain("wallet");
    expect(
      (
        await ok<CommunityPreview>(host, "/community/groups/" + privateId)
      ).pools.map((p) => p.address),
    ).toEqual([b]);
    // Public preview visibility follows on-chain open status, rather than a stale close timestamp.
    poolStates.set(a, {
      status: "final",
      outcome: "yes",
      closeAt: Math.floor(future.getTime() / 1000),
    });
    expect(
      (await ok<CommunityPreview>(null, "/community/groups/" + publicId)).pools,
    ).toEqual([]);
  });
  it("pages public search results with stable ordering", async () => {
    await db.query(`INSERT INTO consumer.groups(id,name,description,visibility)
      SELECT gen_random_uuid(),'Pager '||n,'','public' FROM generate_series(1,26) n`);
    const first = await ok<CommunityDirectory>(
      null,
      "/community/groups?q=Pager&sort=new",
    );
    expect(first.groups).toHaveLength(24);
    expect(first.nextOffset).toBe(24);
    const second = await ok<CommunityDirectory>(
      null,
      "/community/groups?q=Pager&sort=new&offset=24",
    );
    expect(second.groups).toHaveLength(2);
    expect(second.nextOffset).toBeNull();
    expect(
      new Set([...first.groups, ...second.groups].map((g) => g.id)).size,
    ).toBe(26);
  });
  it("deduplicates personal stakes/tickets and ignores private entries of other actors, voids and incomplete tickets", async () => {
    const good = await pool(privateId, "Cricket", "yes"),
      bad = await pool(privateId, "Cricket", "no");
    const voided = await pool(privateId, "Cricket", "void"),
      both = await pool(privateId, "Other", "yes");
    const pending = await pool(privateId, "Other", "pending", {
      status: "proposed",
    });
    const old = await pool(privateId, "Football", "yes"),
      missing = await pool(privateId, "Other", "yes");
    poolStates.delete(missing);
    for (const [id, side] of [
      [good, "yes"],
      [good, "yes"],
      [bad, "yes"],
      [voided, "yes"],
      [both, "yes"],
      [both, "no"],
      [pending, "yes"],
      [missing, "no"],
    ] as const)
      await stake(id, uid, side);
    await stake(old, uid, "yes", new Date(Date.now() - 100 * 86400000));
    await stake(good, fid, "yes");
    const contest = randomUUID();
    await db.query(
      `INSERT INTO consumer.market_parlays(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,title,mode,entry_fee,max_team,leg_count,legs_hash,close_at,confirmed_at)
      VALUES($1,$2,$3,'solana','devnet','prog',$1::uuid::text,1,'wallet','Triple','closest',10000000,3,3,'hash',$4,now())`,
      [contest, privateId, uid, past],
    );
    contests.set(contest, {
      status: "final",
      closeAt: Math.floor(past.getTime() / 1000),
      cancelled: false,
      nLegs: 3,
      resultsVoid: 4,
    });
    const entry = randomUUID(),
      incomplete = randomUUID(),
      other = randomUUID();
    entries.set(entry, { contest, locked: true, scored: true, score: 1 });
    entries.set(incomplete, {
      contest,
      locked: false,
      scored: false,
      score: 0,
    });
    entries.set(other, { contest, locked: true, scored: true, score: 2 });
    for (const [address, user, kind] of [
      [entry, uid, "ticket"],
      [entry, uid, "fund"],
      [incomplete, uid, "ticket"],
      [other, fid, "ticket"],
    ]) {
      await db.query(
        `INSERT INTO consumer.market_parlay_receipts(id,parlay_id,user_id,wallet,kind,entry,amount,signature)
       VALUES($1,$2,$3,'wallet',$4,$5,5000000,$1::uuid::text)`,
        [randomUUID(), contest, user, kind, address],
      );
    }
    expect((await call(null, "/account/prediction-stats")).status).toBe(401);
    const stats = await ok<PredictionStats>(
      host,
      "/account/prediction-stats?period=30",
    );
    // One existing public and one existing private pool from the previous test.
    expect(stats.pools).toEqual({
      total: 8,
      correct: 2,
      incorrect: 1,
      pending: 2,
      unscored: 2,
      unavailable: 1,
    });
    expect(stats.categories).toContainEqual({
      category: "Cricket",
      correct: 1,
      incorrect: 1,
    });
    expect(stats.parlays).toEqual({
      total: 2,
      pending: 0,
      resolved: 1,
      incomplete: 1,
      unavailable: 0,
      correctLegs: 1,
      scoredLegs: 2,
    });
    expect(
      (await ok<PredictionStats>(host, "/account/prediction-stats")).pools
        .correct,
    ).toBe(stats.pools.correct + 1);
    expect(
      (await ok<PredictionStats>(friend, "/account/prediction-stats")).parlays
        .total,
    ).toBe(1);
    expect(JSON.stringify(stats)).not.toContain(uid);
  });
  it("host templates persist and schedule separate rooms atomically with duplicate retry and access checks", async () => {
    const path = "/groups/" + publicId + "/matchday-templates";
    const draft = {
      name: "Saturday calls",
      description: "Friends watch together",
      sport: "football",
    };
    expect((await call(friend, path)).status).toBe(403);
    expect((await call(friend, path, "POST", draft)).status).toBe(403);
    const t = await ok<MatchdayTemplate>(host, path, "POST", draft);
    expect((await ok<MatchdayTemplate[]>(host, path))[0]).toEqual(t);
    expect((await call(host, path, "POST", draft)).status).toBe(409);
    expect(
      (
        await call(
          host,
          "/groups/" + privateId + "/matchday-templates/" + t.id + "/schedule",
          "POST",
          { startsAt: [future.toISOString()] },
        )
      ).status,
    ).toBe(404);
    const dates = [future, new Date(future.getTime() + 7 * 86400000)].map((d) =>
      d.toISOString(),
    );
    const res = await ok<{ roomIds: string[] }>(
      host,
      path + "/" + t.id + "/schedule",
      "POST",
      { startsAt: dates },
    );
    expect(res.roomIds).toHaveLength(2);
    expect(
      await ok(host, path + "/" + t.id + "/schedule", "POST", {
        startsAt: dates,
      }),
    ).toEqual(res);
    expect(
      (
        await call(host, path + "/" + t.id + "/schedule", "POST", {
          startsAt: [dates[0], dates[0]],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(host, path + "/" + t.id + "/schedule", "POST", {
          startsAt: [past.toISOString()],
        })
      ).status,
    ).toBe(400);
    const days = await ok<any[]>(friend, "/groups/" + publicId + "/matchdays");
    const created = days.filter((d) => res.roomIds.includes(d.roomId));
    expect(created).toHaveLength(2);
    for (const day of created)
      expect(day).toMatchObject({
        name: draft.name,
        description: draft.description,
        sport: draft.sport,
        score: null,
        poolIds: [],
        parlayIds: [],
      });
    await ok(host, path + "/" + t.id + "/delete", "POST", {});
    expect(await ok(host, path)).toEqual([]);
    expect(
      (await ok<any[]>(host, "/groups/" + publicId + "/matchdays")).filter(
        (d) => res.roomIds.includes(d.roomId),
      ),
    ).toHaveLength(2);
  });
});
