import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { createConsumerApi } from "./app";
import { migrate, migrationManifest } from "./migrations";
import type { Database, Tx } from "./db";
import type { Matchday, MatchdayCalls } from "@vertigo/consumer-contracts";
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
const origin = "http://127.0.0.1:3200";
const call = async (
  who: string | null,
  path: string,
  method = "GET",
  body?: unknown,
) => {
  const app = createConsumerApi({
    db,
    origin,
    authenticate: async () => (who ? { subject: who, sessionId: who } : null),
  });
  return app.request("/api/v1" + path, {
    method,
    headers: { origin, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
};
async function ok<T = any>(
  who: string,
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const r = await call(who, path, method, body);
  const b = await r.json();
  expect(r.status, b?.error?.message).toBeLessThan(300);
  return b.data as T;
}
beforeAll(async () => {
  await pg.exec("CREATE ROLE consumer_runtime");
  await migrate(db);
  await migrate(db);
}, 30000);
afterAll(async () => {
  await pg.close();
});
describe("Matchdays with existing social permissions and verified pool receipts", () => {
  it("persists a scheduled room, restricts edits, links only same-group parlays, and shares only consented calls", async () => {
    const host = "match-host",
      friend = "match-friend",
      other = "match-other";
    const g = await ok(host, "/groups", "POST", {
      name: "Weekend XI",
      visibility: "private",
    });
    const otherGroup = await ok(other, "/groups", "POST", {
      name: "Other",
      visibility: "private",
    });
    const invite = await ok(host, `/groups/${g.id}/invites`, "POST", {
      hours: 24,
      maxUses: 1,
    });
    await ok(friend, `/invites/${invite.token}/accept`, "POST");
    const creator = (await ok(host, "/me")).id,
      member = (await ok(friend, "/me")).id;
    const path = `/groups/${g.id}/matchdays`,
      startsAt = new Date(Date.now() + 3600000).toISOString();
    const input = {
      name: "North vs South",
      description: "Saturday match",
      sport: "football",
      startsAt,
      score: null,
      parlayIds: [],
    };
    expect((await call(null, path)).status).toBe(401);
    expect((await call(other, path)).status).toBe(404);
    expect((await call(friend, path, "POST", input)).status).toBe(403);
    const { roomId } = await ok(host, path, "POST", input);
    expect((await ok<Matchday[]>(friend, path))[0]).toMatchObject({
      ...input,
      roomId,
      version: 1,
      poolIds: [],
    });
    expect(
      (await ok(host, `/groups/${g.id}`)).rooms.some(
        (r: any) => r.id === roomId,
      ),
    ).toBe(true);
    expect(
      (
        await call(host, path + "/" + roomId, "PATCH", {
          ...input,
          version: 99,
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await call(friend, path + "/" + roomId, "PATCH", {
          ...input,
          version: 1,
        })
      ).status,
    ).toBe(403);
    const parlayId = randomUUID(),
      foreign = randomUUID();
    for (const [id, gid, owner] of [
      [parlayId, g.id, creator],
      [foreign, otherGroup.id, (await ok(other, "/me")).id],
    ]) {
      await db.query(
        `INSERT INTO consumer.market_parlays(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,title,mode,entry_fee,max_team,leg_count,legs_hash,close_at,confirmed_at)
        VALUES($1,$2,$3,'solana','devnet','prog',$1::uuid::text,1,'wallet','Weekend duo','perfect',10000000,2,2,'hash',$4,now())`,
        [id, gid, owner, startsAt],
      );
    }
    expect(
      (
        await call(host, path + "/" + roomId, "PATCH", {
          ...input,
          version: 1,
          parlayIds: [foreign],
        })
      ).status,
    ).toBe(400);
    await ok(host, path + "/" + roomId, "PATCH", {
      ...input,
      version: 1,
      parlayIds: [parlayId],
    });
    expect((await ok<Matchday[]>(friend, path))[0]).toMatchObject({
      version: 2,
      parlayIds: [parlayId],
    });
    const poolId = randomUUID();
    await db.query(
      `INSERT INTO consumer.market_pools(id,group_id,room_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,close_at,confirmed_at)
      VALUES($1,$2,$3,$4,'solana','devnet','prog',$1::uuid::text,1,'wallet','Will North win?','Official result','Official source','Football','standard',$5,now())`,
      [poolId, g.id, roomId, creator, startsAt],
    );
    const calls = path + "/" + roomId + "/calls";
    expect(
      (await call(friend, calls, "POST", { poolId, side: "yes" })).status,
    ).toBe(403);
    expect((await call(other, calls)).status).toBe(404);
    await db.query(
      `INSERT INTO consumer.market_receipts(id,pool_id,user_id,wallet,kind,side,amount,signature) VALUES($1,$2,$3,'friend-wallet','stake','yes',5000000,'fixture-receipt')`,
      [randomUUID(), poolId, member],
    );
    expect((await ok<MatchdayCalls>(friend, calls)).eligible).toEqual([
      { poolId, side: "yes" },
    ]);
    expect((await ok<MatchdayCalls>(host, calls)).shared).toEqual([]);
    expect(
      (await call(friend, calls, "POST", { poolId, side: "no" })).status,
    ).toBe(403);
    await ok(friend, calls, "POST", { poolId, side: "yes" });
    const shared = (await ok<MatchdayCalls>(host, calls)).shared;
    expect(shared).toEqual([
      { poolId, userId: member, displayName: "New member", side: "yes" },
    ]);
    expect(JSON.stringify(shared)).not.toContain("friend-wallet");
    await db.query(
      "UPDATE consumer.market_pools SET close_at=now()-interval '1 second' WHERE id=$1",
      [poolId],
    );
    expect(
      (await call(friend, calls, "POST", { poolId, side: "yes" })).status,
    ).toBe(409);
    await ok(friend, calls, "POST", { poolId, side: null });
    expect((await ok<MatchdayCalls>(host, calls)).shared).toEqual([]);
    await ok(host, `/groups/${g.id}/members/${member}/remove`, "POST", {});
    expect((await call(friend, path)).status).toBe(404);
    expect((await call(friend, calls)).status).toBe(404);
  });
});
