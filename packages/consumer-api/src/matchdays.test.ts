import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { createConsumerApi } from "./app";
import { migrate, migrationManifest } from "./migrations";
import type { Database, Tx } from "./db";
import type { ChainEntry, ChainPool } from "./markets/solana/chain";
import type { ActivityFeed, GroupSeasonStandings, Matchday, MatchdayCalls, MatchdayParticipation } from "@vertigo/consumer-contracts";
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
const states = new Map<string, { status: "final" | "disputed" | "proposed"; outcome: "yes" | "no" | "void" }>();
const reminderPools = new Map<string, ChainPool>();
const entries = new Map<string, ChainEntry>();
const operators: string[] = [];
let chainFailure = false;
const reads: string[][] = [];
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
    care: { operatorIds: operators, analytics: { enabled: true, environment: "testnet" } },
    matchdayChain: {
      cluster: "devnet",
      programId: "prog",
      async readPools(addresses) {
        reads.push(addresses);
        if (chainFailure) throw new Error("Fixture RPC unavailable");
        return addresses.map((address) => states.get(address) ?? null);
      },
    },
    activityChain: {
      cluster: "devnet", programId: "prog",
      readPools: async (addresses) => addresses.map((address) => reminderPools.get(address) ?? null),
      readContests: async () => [], readEntryAccounts: async (ids) => ids.map(id => entries.get(id) ?? null),
    },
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

describe("Group season standings", () => {
  it("scores opt-in final outcomes across rooms and years with membership and privacy boundaries", async () => {
    const host = "season-host", friend = "season-friend", third = "season-third", outsider = "season-outsider";
    const group = await ok(host, "/groups", "POST", { name: "Season group", visibility: "private" });
    const invite = await ok(host, `/groups/${group.id}/invites`, "POST", { hours: 24, maxUses: 2 });
    await ok(friend, `/invites/${invite.token}/accept`, "POST");
    await ok(third, `/invites/${invite.token}/accept`, "POST");
    const owner = (await ok(host, "/me")).id;
    const joined = (await ok(friend, "/me")).id;
    const member = (await ok(third, "/me")).id;
    const foreign = await ok(outsider, "/groups", "POST", { name: "Other season group", visibility: "public" });
    const foreignOwner = (await ok(outsider, "/me")).id;
    const year = new Date().getUTCFullYear();
    const root = `/groups/${group.id}/matchdays`;
    const path = root + "/standings";
    const makeDay = (path: string, who: string, startsAt: string) =>
      ok<{ roomId: string }>(who, path, "POST", {
        name: "Season fixture", sport: "other", startsAt,
        description: "", score: null, parlayIds: [],
      });
    const { roomId: first } = await makeDay(root, host, `${year}-01-01T00:00:00Z`);
    const { roomId: second } = await makeDay(root, host, `${year}-02-01T00:00:00Z`);
    const { roomId: previous } = await makeDay(root, host, `${year}-01-01T00:00:00+05:30`);
    const publicRoot = `/groups/${foreign.id}/matchdays`;
    const { roomId: elsewhere } = await makeDay(publicRoot, outsider, `${year}-01-01T00:00:00Z`);

    const seed = async (roomId: string, result: "yes" | "no" | "void", votes: [string, "yes" | "no"][], opts: {
      status?: "final" | "disputed" | "proposed"; cluster?: string; program?: string;
      groupId?: string; creator?: string; confirmed?: boolean; future?: boolean;
    } = {}) => {
      const id = randomUUID();
      await db.query(
        `INSERT INTO consumer.market_pools(id,group_id,room_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,close_at,confirmed_at)
          VALUES($1,$2,$3,$4,'solana',$5,$6,$1::uuid::text,1,'private-wallet','Which side wins?','Official result','Official source','Other','standard',$7,$8)`,
        [id, opts.groupId ?? group.id, roomId, opts.creator ?? owner, opts.cluster ?? "devnet", opts.program ?? "prog",
          new Date(Date.now() + (opts.future ? 60_000 : -60_000)), opts.confirmed === false ? null : new Date()],
      );
      for (const [user, side] of votes)
        await db.query("INSERT INTO consumer.matchday_calls(room_id,pool_id,user_id,side) VALUES($1,$2,$3,$4)", [roomId, id, user, side]);
      states.set(id, { status: opts.status ?? "final", outcome: result });
      return id;
    };

    const a = await seed(first, "yes", [[owner, "yes"], [joined, "yes"], [member, "yes"]]);
    const b = await seed(second, "no", [[joined, "no"], [member, "no"]]);
    const old = await seed(previous, "no", [[owner, "yes"]]);
    await seed(first, "yes", [[owner, "no"]], { future: true });
    const proposed = await seed(first, "yes", [[owner, "no"]], { status: "proposed" });
    const disputed = await seed(second, "yes", [[owner, "no"]], { status: "disputed" });
    const voided = await seed(second, "void", [[owner, "no"]]);
    await seed(first, "yes", [[owner, "no"]], { confirmed: false });
    await seed(second, "yes", [[owner, "no"]], { cluster: "localnet" });
    await seed(second, "yes", [[owner, "no"]], { program: "other" });
    await seed(elsewhere, "yes", [[foreignOwner, "yes"]], { groupId: foreign.id, creator: foreignOwner });
    const unshared = await seed(first, "no", []);
    await db.query(
      `INSERT INTO consumer.market_receipts(id,pool_id,user_id,wallet,kind,side,amount,signature)
      VALUES($1,$2,$3,'private-wallet','stake','no',9500000,'private-signature')`,
      [randomUUID(), unshared, owner],
    );

    // Older matchdays must count even when the directory has rotated them out.
    await db.query(
      `WITH rooms AS (
        INSERT INTO consumer.rooms(id,group_id,name,description)
        SELECT gen_random_uuid(),$1,'Later fixture','' FROM generate_series(1,101)
        RETURNING id
      )
      INSERT INTO consumer.matchdays(room_id,sport,starts_at) SELECT id,'other',$2 FROM rooms`,
      [group.id, new Date(Date.UTC(year, 5, 1))],
    );
    expect((await ok<Matchday[]>(host, root)).some((day) => day.roomId === first)).toBe(false);
    expect((await call(null, path)).status).toBe(401);
    expect((await call(outsider, path)).status).toBe(404);
    expect((await call(host, publicRoot + "/standings")).status).toBe(403);
    expect((await call(host, path + "?season=2026-02")).status).toBe(400);
    const response = await call(friend, path);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const { data } = await response.json() as { data: GroupSeasonStandings };
    expect(data).toMatchObject({ season: year, seasons: [year, year - 1], matchdays: 2, pools: 2 });
    expect(data.rows).toHaveLength(3);
    expect(data.rows.slice(0, 2).map((row) => row.userId).sort()).toEqual([joined, member].sort());
    expect(data.rows.map(({ rank, correct, settled }) => [rank, correct, settled])).toEqual([[1, 2, 2], [1, 2, 2], [3, 1, 1]]);
    expect(Object.keys(data.rows[0]!).sort()).toEqual(["correct", "displayName", "rank", "settled", "userId"]);
    expect(reads.at(-1)?.toSorted()).toEqual([a, b, proposed, disputed, voided].sort());

    const historic = await ok<GroupSeasonStandings>(host, path + "?season=" + (year - 1));
    expect(historic).toMatchObject({ matchdays: 1, pools: 1, rows: [{ userId: owner, rank: 1, correct: 0, settled: 1 }] });
    expect(reads.at(-1)).toEqual([old]);
    expect(await ok(host, path + "?season=" + (year - 2))).toMatchObject({ rows: [], matchdays: 0, pools: 0 });
    await ok(friend, root + "/" + second + "/calls", "POST", { poolId: b, side: null });
    expect((await ok<GroupSeasonStandings>(host, path)).rows[0]).toMatchObject({ userId: member, settled: 2, rank: 1 });
    await ok(host, `/groups/${group.id}/members/${member}/remove`, "POST", {});
    expect((await call(third, path)).status).toBe(404);
    expect((await ok<GroupSeasonStandings>(host, path)).rows.map((row) => row.userId).sort()).toEqual([owner, joined].sort());
    chainFailure = true;
    try {
      expect((await call(host, path)).status).toBe(503);
    } finally {
      chainFailure = false;
    }
  });
});

describe("Matchday RSVPs and reminders", () => {
  it("scopes participation to members and follows reschedules and live pool deadlines in Activity", async () => {
    const host="rsvp-host", friend="rsvp-friend", stranger="rsvp-stranger";
    const g=await ok(host,"/groups","POST",{name:"Derby friends",visibility:"private"});
    const foreign=await ok(host,"/groups","POST",{name:"Other friends",visibility:"private"});
    const invite=await ok(host,`/groups/${g.id}/invites`,"POST",{hours:24,maxUses:1});
    await ok(friend,`/invites/${invite.token}/accept`,"POST");
    const owner=(await ok(host,"/me")).id, member=(await ok(friend,"/me")).id;
    const soon=new Date(Date.now()+20*60_000).toISOString(),later=new Date(Date.now()+3*3600_000).toISOString();
    const input={name:"Derby night",description:"Watch with friends",sport:"football",startsAt:soon,score:null,parlayIds:[]};
    const root=`/groups/${g.id}/matchdays`;
    const {roomId}=await ok(host,root,"POST",input);
    const day=root+"/"+roomId, path=day+"/participation";
    const reminders=async(who:string)=>(await ok<ActivityFeed>(who,"/activity")).items.filter(i=>i.kind==="reminder");
    expect((await call(null,path)).status).toBe(401);
    expect((await call(stranger,path)).status).toBe(404);
    expect((await call(host,`/groups/${foreign.id}/matchdays/${roomId}/participation`)).status).toBe(404);
    await ok(host,path,"PATCH",{rsvp:"maybe"});
    await ok(friend,path,"PATCH",{rsvp:"going"});
    const prefs=await ok<MatchdayParticipation>(friend,path,"PATCH",{leadMinutes:30});
    expect(prefs).toMatchObject({rsvp:"going",leadMinutes:30,remindersEnabled:true});
    expect(prefs.attendees.map(x=>x.rsvp).sort()).toEqual(["going","maybe"]);
    expect((await ok<MatchdayParticipation>(host,path)).leadMinutes).toBeNull();
    expect((await call(friend,path,"PATCH",{leadMinutes:5})).status).toBe(400);
    expect((await reminders(host))).toEqual([]);
    const [initial]=await reminders(friend);
    expect(initial).toMatchObject({title:"Derby night starts soon",target:{kind:"matchday",groupId:g.id,roomId}});
    await ok(friend,"/activity/read","POST",{ids:[initial!.id]});
    expect((await reminders(friend))[0]?.readAt).toBeTruthy();

    // The group lock protects the schedule and notification changes in the same save.
    await ok(host,day,"PATCH",{...input,startsAt:later,version:1});
    const moved=await reminders(friend);
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatchObject({title:"Derby night was rescheduled",target:{kind:"matchday",groupId:g.id,roomId}});
    expect(moved[0]?.detail).toContain(new Date(later).toUTCString());
    expect((await reminders(host))[0]?.title).toBe("Derby night was rescheduled");
    await ok(host,day,"PATCH",{...input,startsAt:later,version:2,description:"Edited description"});
    expect((await reminders(friend))[0]?.id).toBe(moved[0]?.id);
    const nextSoon=new Date(Date.now()+24*60_000).toISOString();
    await ok(host,day,"PATCH",{...input,startsAt:nextSoon,version:3});
    const recalculated=(await reminders(friend)).find(row=>row.title==="Derby night starts soon");
    expect(recalculated?.id).not.toBe(initial?.id);
    expect(recalculated?.readAt).toBeNull();

    const poolId=randomUUID();
    const close=new Date(Date.now()+22*60_000);
    await db.query(`INSERT INTO consumer.market_pools(id,group_id,room_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,close_at,confirmed_at)
      VALUES($1,$2,$3,$4,'solana','devnet','prog',$1::uuid::text,1,'wallet','Who wins?','Official result','Official source','Football','standard',$5,now())`,
      [poolId,g.id,roomId,owner,close]);
    reminderPools.set(poolId,{status:"open",closeAt:Math.floor(+close/1000)} as ChainPool);
    const poolPath=path+"/pools/"+poolId;
    expect((await call(friend,path+"/pools/"+randomUUID(),"PATCH",{leadMinutes:30})).status).toBe(404);
    await ok(friend,poolPath,"PATCH",{leadMinutes:15});
    expect((await reminders(friend)).some(row=>row.target?.kind==="pool")).toBe(false);
    await ok(friend,poolPath,"PATCH",{leadMinutes:30});
    expect((await reminders(friend)).find(row=>row.target?.kind==="pool")).toMatchObject({
      title:"Entries close soon",detail:"Who wins?",needsAction:true,target:{kind:"pool",address:poolId},
    });
    reminderPools.set(poolId,{status:"final",closeAt:Math.floor(+close/1000)} as ChainPool);
    expect((await reminders(friend)).some(row=>row.target?.kind==="pool")).toBe(false);
    expect((await call(friend,poolPath,"PATCH",{leadMinutes:60})).status).toBe(409);
    await ok(friend,poolPath,"PATCH",{leadMinutes:null});
    await db.query(`INSERT INTO consumer.account_settings(user_id,match_reminders,referral_code) VALUES($1,false,$2)
      ON CONFLICT(user_id) DO UPDATE SET match_reminders=false`,[member,"a".repeat(24)]);
    expect((await ok<MatchdayParticipation>(friend,path)).remindersEnabled).toBe(false);
    expect(await reminders(friend)).toEqual([]);
    await ok(host,`/groups/${g.id}/members/${member}/remove`,"POST",{});
    expect((await call(friend,path)).status).toBe(404);
    expect((await ok<MatchdayParticipation>(host,path)).attendees.map(x=>x.userId)).toEqual([owner]);
  });
});

describe("Matchday competitions and workshops", () => {
  it("reuses a finalized matchday with fresh markets, scores selected rounds and schedules recurring rounds", async () => {
    const host = "league-host", friend = "league-friend", stranger = "league-stranger";
    const group = await ok(host, "/groups", "POST", { name: "League group", visibility: "private" });
    const friendInvite = await ok(host, `/groups/${group.id}/invites`, "POST", { hours: 24, maxUses: 1 });
    await ok(friend, `/invites/${friendInvite.token}/accept`, "POST");
    const creator = (await ok(host, "/me")).id, member = (await ok(friend, "/me")).id;
    const root = `/groups/${group.id}`, days = root + "/matchdays";
    const relative = (hours: number) => new Date(Date.now() + hours * 3600000).toISOString();
    const input = { name: "League fixture", description: "", sport: "other", score: null };
    const first = (await ok(host, days, "POST", { ...input, startsAt: relative(-48), parlayIds: [] })).roomId;
    const second = (await ok(host, days, "POST", { ...input, startsAt: relative(-24), parlayIds: [] })).roomId;
    async function addPool(room: string, question: string, closeAt: string) {
      const id = randomUUID();
      await db.query(`INSERT INTO consumer.market_pools(id,group_id,room_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,close_at,confirmed_at)
        VALUES($1,$2,$3,$4,'solana','devnet','prog',$1::uuid::text,1,'wallet',$5,'Official results','Official source','Other','standard',$6,now())`,
      [id, group.id, room, creator, question, closeAt]);
      return id;
    }
    async function addParlay(title: string, closeAt: string) {
      const id = randomUUID();
      await db.query(`INSERT INTO consumer.market_parlays(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,title,mode,entry_fee,max_team,leg_count,legs_hash,close_at,confirmed_at)
        VALUES($1,$2,$3,'solana','devnet','prog',$1::uuid::text,1,'wallet',$4,'perfect',10000000,2,2,'hash',$5,now())`,
      [id, group.id, creator, title, closeAt]);
      return id;
    }
    const oldPool = await addPool(first, "Will the old pair win?", relative(-49));
    const sourcePool = await addPool(second, "Will North win?", relative(-25));
    const sourceParlay = await addParlay("Last week's double", relative(-25));
    await db.query("INSERT INTO consumer.matchday_parlays(room_id,parlay_id) VALUES($1,$2)", [second, sourceParlay]);
    states.set(oldPool, { status: "final", outcome: "yes" });
    states.set(sourcePool, { status: "final", outcome: "no" });
    await db.query(`INSERT INTO consumer.matchday_calls(room_id,pool_id,user_id,side) VALUES($1,$2,$5,'yes'),($3,$4,$6,'no')`,
      [first, oldPool, second, sourcePool, creator, member]);
    expect(await ok(friend, days + "/" + second + "/recap-ranks")).toEqual([
      expect.objectContaining({ userId: member, rank: 1, previousRank: null }),
    ]);
    const rematch = days + "/" + second + "/rematch";
    const rematchInput = { ...input, name: "Next fixture", startsAt: relative(4) };
    expect((await call(friend, rematch, "POST", rematchInput)).status).toBe(403);
    expect((await call(stranger, rematch, "POST", rematchInput)).status).toBe(404);
    const target = (await ok(host, rematch, "POST", rematchInput)).roomId;
    expect(await ok(host, rematch, "POST", rematchInput)).toEqual({ roomId: target });
    const targetPath = days + "/" + target + "/rematch";
    expect(await ok(friend, targetPath)).toMatchObject({
      sourceRoomId: second, items: [
        { sourceId: sourcePool, kind: "pool", publishedId: null },
        { sourceId: sourceParlay, kind: "parlay", publishedId: null },
      ],
    });
    const nextPool = await addPool(target, "Will South win?", relative(2));
    const latePool = await addPool(target, "Late pool", relative(6));
    const nextParlay = await addParlay("Next fixture double", relative(2));
    const link = { kind: "pool", sourceId: sourcePool, publishedId: nextPool };
    expect((await call(host, targetPath, "PATCH", { ...link, publishedId: latePool })).status).toBe(400);
    expect((await call(friend, targetPath, "PATCH", link)).status).toBe(403);
    expect(await ok(host, targetPath, "PATCH", link)).toEqual({ id: nextPool });
    expect(await ok(host, targetPath, "PATCH", link)).toEqual({ id: nextPool });
    await ok(host, targetPath, "PATCH", { kind: "parlay", sourceId: sourceParlay, publishedId: nextParlay });
    expect(await ok(host, days)).toEqual(expect.arrayContaining([
      expect.objectContaining({ roomId: target, poolIds: expect.arrayContaining([nextPool]), parlayIds: [nextParlay] }),
      expect.objectContaining({ roomId: second, poolIds: [sourcePool], parlayIds: [sourceParlay] }),
    ]));
    expect((await db.query("SELECT 1 FROM consumer.market_receipts WHERE pool_id=$1", [nextPool])).rows).toEqual([]);

    const competitions = root + "/matchday-competitions";
    const competition = { name: "Weekend league", description: "This series only", roomIds: [second] };
    expect((await call(friend, competitions, "POST", competition)).status).toBe(403);
    const { id } = await ok(host, competitions, "POST", competition);
    expect(await ok(friend, competitions + "/" + id + "/standings")).toMatchObject({
      pools: 1, matchdays: 1, rows: [expect.objectContaining({ userId: member, correct: 1 })],
    });
    const t = root + "/matchday-templates";
    const template = await ok(host, t, "POST", { name: "Recurring fixture", description: "", sport: "other" });
    const schedule = { startsAt: [relative(24), relative(48)], competitionId: id };
    const scheduled = await ok(host, t + "/" + template.id + "/schedule", "POST", schedule);
    expect(await ok(host, t + "/" + template.id + "/schedule", "POST", schedule)).toEqual(scheduled);
    expect(await ok(friend, competitions)).toMatchObject([{ id, version: 3, rounds: [
      { roomId: second }, { roomId: scheduled.roomIds[0] }, { roomId: scheduled.roomIds[1] },
    ] }]);
    expect((await call(host, competitions + "/" + id, "PATCH", { ...competition, version: 2 })).status).toBe(409);
    await ok(host, competitions + "/" + id, "PATCH", {
      ...competition, version: 3, roomIds: [first, second, ...scheduled.roomIds],
    });

    const workshops = root + "/parlay-workshops";
    const workshop = await ok(friend, workshops, "POST", { title: "Friends' double" });
    const picks = workshops + "/" + workshop.id + "/pools";
    for (const poolId of [nextPool, latePool]) await ok(friend, picks, "PATCH", { poolId });
    expect((await call(friend, picks, "PATCH", { poolId: oldPool })).status).toBe(400);
    const parlay = await addParlay("Friends' double", relative(1));
    await db.query(`INSERT INTO consumer.market_parlay_legs(parlay_id,idx,question,criteria)
      VALUES($1,0,'Will South win?','Official results'),($1,1,'Late pool','Official results')`, [parlay]);
    const publish = workshops + "/" + workshop.id + "/publish";
    expect((await call(friend, publish, "PATCH", { parlayId: parlay, poolIds: [nextPool, latePool] })).status).toBe(403);
    expect((await call(host, publish, "PATCH", { parlayId: parlay, poolIds: [latePool, nextPool] })).status).toBe(400);
    await ok(host, publish, "PATCH", { parlayId: parlay, poolIds: [nextPool, latePool] });
    expect(await ok(friend, workshops)).toMatchObject([{ id: workshop.id, publishedId: parlay, suggestions: [{ poolId: nextPool, legIndex: 0 }, { poolId: latePool, legIndex: 1 }] }]);
    expect((await call(friend, picks, "PATCH", { poolId: nextPool, remove: true })).status).toBe(409);
  });

  it("measures only consented pilot activity, uses confirmed ticket state and restricts access", async () => {
    const host = "funnel-host", member = "funnel-friend", privateUser = "funnel-private";
    const group = await ok(host, "/groups", "POST", { name: "Pilot sample group", visibility: "private" });
    const owner = (await ok(host, "/me")).id;
    const user = (await ok(member, "/me")).id;
    const excluded = (await ok(privateUser, "/me")).id;
    operators.push(owner);
    const metrics = "/care/operator/pilot-funnels";
    expect((await call(member, metrics)).status).toBe(403);
    for (const id of [user, excluded]) {
      await db.query("INSERT INTO consumer.pilot_members(user_id,cohort,changed_by) VALUES($1,'pilot',$2)", [id, owner]);
    }
    await ok(member, "/care/settings", "PATCH", { analyticsConsent: true });
    const start = new Date(Date.now() - 3600000);
    const invite = await ok(host, `/groups/${group.id}/invites`, "POST", { hours: 2, maxUses: 2 });
    await ok(member, `/invites/${invite.token}/accept`, "POST");
    await ok(privateUser, `/invites/${invite.token}/accept`, "POST");
    await db.query("UPDATE consumer.analytics_facts SET occurred_at=$2 WHERE user_id=$1 AND event='invite_accepted'", [user, start]);
    for (const hours of [2, 26]) {
      const { roomId } = await ok(host, `/groups/${group.id}/matchdays`, "POST", {
        name: "Pilot fixture", description: "", sport: "other",
        startsAt: new Date(Date.now() - hours * 3600000).toISOString(),
        score: null, parlayIds: [],
      });
      const id = randomUUID();
      await db.query(`INSERT INTO consumer.market_pools(id,group_id,room_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,close_at,confirmed_at)
        VALUES($1,$2,$3,$4,'solana','devnet','prog',$1::uuid::text,1,'wallet','Did it happen?','Official result','Official source','Other','standard',now(),now())`, [id,group.id,roomId,owner]);
      await db.query(`INSERT INTO consumer.market_receipts(id,pool_id,user_id,wallet,kind,side,amount,signature,created_at)
        VALUES(gen_random_uuid(),$1,$2,'wallet','stake','yes',5000000,$1::uuid::text,$3)`,
        [id,user,new Date(+start+15*60000)]);
    }
    const parlay = randomUUID();
    await db.query(`INSERT INTO consumer.market_parlays(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,title,mode,entry_fee,max_team,leg_count,legs_hash,close_at,confirmed_at)
      VALUES($1,$2,$3,'solana','devnet','prog',$1::uuid::text,1,'wallet','Pilot duo','perfect',10000000,2,2,'hash',now(),now())`, [parlay,group.id,owner]);
    await db.query(`INSERT INTO consumer.market_parlay_receipts(id,parlay_id,user_id,wallet,kind,entry,amount,signature)
      VALUES(gen_random_uuid(),$1,$2,'wallet','ticket','split',6000000,'split-sig'),
      (gen_random_uuid(),$1,$3,'excluded','ticket','excluded',6000000,'excluded-sig')`, [parlay,user,excluded]);
    entries.set("split", { address: "split", contest: parlay, members: ["a", "b"], locked: false } as unknown as ChainEntry);
    expect(await ok(host, metrics)).toEqual({
      enabled: true,
      activation: { eligible: 1, completed: 1, medianMinutes: 15 },
      returnGroups: { eligible: 1, completed: 1 }, returningPeople:1, settlements:{completed:0,eligible:0,medianSeconds:null},
      funding: { eligible: 1, completed: 0, unavailable: 0 },
    });
    entries.get("split")!.locked = true;
    expect((await ok(host, metrics)).funding.completed).toBe(1);
    await ok(member, "/care/settings", "PATCH", { analyticsConsent: false });
    expect((await ok(host, metrics)).activation.eligible).toBe(0);
    expect((await ok(host, metrics)).funding.eligible).toBe(0);
  });
});
