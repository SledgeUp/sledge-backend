import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import type { ActivityFeed, ActivityItem } from "@vertigo/consumer-contracts";
import type { ActivityChain } from "./activity";
import { createConsumerApi } from "./app";
import type { Database, Tx } from "./db";
import { migrate, migrationManifest } from "./migrations";
import type {
  ChainContest,
  ChainEntry,
  ChainPool,
} from "./markets/solana/chain";

const pg = new PGlite();
function adapter(p: Pick<PGlite, "query" | "exec">): Tx {
  return {
    async query<T extends Record<string, unknown>>(
      sql: string,
      values?: unknown[],
    ) {
      if (migrationManifest.some((m) => m.sql === sql)) {
        await p.exec(sql);
        return { rows: [] };
      }
      return { rows: (await p.query<T>(sql, values)).rows };
    },
  };
}
const db: Database = {
  ...adapter(pg),
  transaction: (fn) => pg.transaction((p) => fn(adapter(p))),
};
const origin = "http://127.0.0.1:3200";
const entries = new Map<string, ChainEntry>();
const pools = new Map<string, ChainPool>();
const contests = new Map<string, ChainContest>();
const chain: ActivityChain = {
  cluster: "devnet",
  programId: "test-program",
  readEntryAccounts: async (addresses) =>
    addresses.map((a) => entries.get(a) ?? null),
  readPools: async (addresses) => addresses.map((a) => pools.get(a) ?? null),
  readContests: async (addresses) =>
    addresses.map((a) => contests.get(a) ?? null),
};
async function api(
  who: string | null,
  path: string,
  method = "GET",
  body?: unknown,
  source = chain,
) {
  const app = createConsumerApi({
    db,
    origin,
    authenticate: async () => (who ? { subject: who, sessionId: who } : null),
    activityChain: source,
  });
  return app.request("/api/v1" + path, {
    method,
    headers: { origin, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function ok<T>(
  who: string,
  path: string,
  method = "GET",
  body?: unknown,
) {
  const response = await api(who, path, method, body);
  const value = await response.json();
  expect(response.status, value.error?.message).toBeLessThan(300);
  return value.data as T;
}
const feed = (who: string) => ok<ActivityFeed>(who, "/activity");
const item = (items: ActivityItem[], kind: ActivityItem["kind"]) =>
  items.find((i) => i.kind === kind);
const identify = (who: string) => ok<{ id: string }>(who, "/me");
const newGroup = (who: string, name: string) =>
  ok<{ id: string }>(who, "/groups", "POST", { name, visibility: "private" });
const username = (who: string, name: string) =>
  ok(who, "/account/details", "PATCH", { username: name });
async function inviteByToken(host: string, friend: string, gid: string) {
  const { token } = await ok<{ token: string }>(
    host,
    `/groups/${gid}/invites`,
    "POST",
    { hours: 24, maxUses: 1 },
  );
  await ok(friend, `/invites/${token}/accept`, "POST");
}
beforeAll(async () => {
  await pg.exec("CREATE ROLE consumer_runtime");
  await migrate(db);
}, 30000);
afterAll(async () => {
  await pg.close();
});

describe("Actionable Activity", () => {
  it("delivers an addressed group invite exclusively to its recipient and enforces expiry, revocation and idempotency", async () => {
    const host = "notify-host",
      friend = "notify-friend",
      other = "notify-other";
    const { id: gid } = await newGroup(host, "The Derby");
    await username(friend, "derby_friend");
    const path = `/groups/${gid}/activity-invites`;
    expect((await api(null, "/activity")).status).toBe(401);
    expect(
      (await api(other, path, "POST", { username: "derby_friend" })).status,
    ).toBe(404);
    const invited = await ok<{ id: string }>(host, path, "POST", {
      username: "Derby_Friend",
    });
    expect(
      await ok<{ id: string }>(host, path, "POST", {
        username: "derby_friend",
      }),
    ).toEqual(invited);
    expect((await feed(other)).items).toEqual([]);
    expect((await api(friend, `/groups/${gid}`)).status).toBe(404);
    expect(item((await feed(friend)).items, "invite")).toMatchObject({
      id: "invite:" + invited.id,
      needsAction: true,
      readAt: null,
      target: { kind: "invite", inviteId: invited.id },
    });
    const respond = `/activity/invites/${invited.id}/respond`;
    expect((await api(other, respond, "POST", { accept: true })).status).toBe(
      404,
    );
    await ok(host, path + "/" + invited.id + "/revoke", "POST", {});
    expect((await api(friend, respond, "POST", { accept: true })).status).toBe(
      410,
    );
    const second = await ok<{ id: string }>(host, path, "POST", {
      username: "derby_friend",
    });
    expect(second.id).not.toBe(invited.id);
    await db.query(
      "UPDATE consumer.activity_group_invites SET expires_at=now()-interval '1 second' WHERE id=$1",
      [second.id],
    );
    expect(
      (
        await api(friend, `/activity/invites/${second.id}/respond`, "POST", {
          accept: true,
        })
      ).status,
    ).toBe(410);
    const third = await ok<{ id: string }>(host, path, "POST", {
      username: "derby_friend",
    });
    const active = `/activity/invites/${third.id}/respond`;
    await ok(friend, "/activity/read", "POST", { ids: ["invite:" + third.id] });
    expect(item((await feed(friend)).items, "invite")).toMatchObject({
      needsAction: true,
      readAt: expect.any(String),
    });
    expect(await ok(friend, active, "POST", { accept: true })).toEqual({
      groupId: gid,
    });
    expect(await ok(friend, active, "POST", { accept: true })).toEqual({
      groupId: gid,
    });
    expect(item((await feed(friend)).items, "invite")).toMatchObject({
      needsAction: false,
      target: { kind: "group", groupId: gid },
    });
  });

  it("projects current review and funding states, hides private tasks after removal, and honors preferences", async () => {
    const host = "slip-host",
      friend = "slip-friend";
    const { id: gid } = await newGroup(host, "Private ticket room");
    await inviteByToken(host, friend, gid);
    const h = (await identify(host)).id,
      f = (await identify(friend)).id;
    const { id: draft } = await ok<{ id: string }>(host, "/drafts", "POST", {
      groupId: gid,
      name: "Derby 6/4",
    });
    await ok(host, `/drafts/${draft}/collaborators`, "POST", { userId: f });
    const contest = randomUUID(),
      address = "contest-" + contest,
      entry = "ticket-" + contest;
    await db.query(
      `INSERT INTO consumer.market_parlays(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,title,mode,entry_fee,max_team,leg_count,legs_hash,close_at,confirmed_at)
      VALUES($1,$2,$3,'solana','devnet',$4,$5,1,'host-wallet','Derby double','perfect',10000000,2,2,'hash',now()+interval '1 hour',now())`,
      [contest, gid, h, chain.programId, address],
    );
    const review = {
      owners: [
        { userId: h, share: "6000000" },
        { userId: f, share: "4000000" },
      ],
    };
    await db.query(
      "INSERT INTO consumer.shared_parlay_workspaces(draft_id,parlay_id,review_number,review,approvals) VALUES($1,$2,3,$3::jsonb,$4::jsonb)",
      [
        draft,
        contest,
        JSON.stringify(review),
        JSON.stringify({ [h]: "host-wallet" }),
      ],
    );
    let items = (await feed(friend)).items;
    expect(item(items, "invite")).toMatchObject({
      target: { kind: "slip", groupId: gid, draftId: draft },
    });
    expect(item(items, "approval")).toMatchObject({
      id: `approval:${draft}:3`,
      needsAction: true,
      target: { kind: "slip", groupId: gid, draftId: draft },
    });
    expect(item(items, "funding")).toBeUndefined();
    await db.query(
      "UPDATE consumer.shared_parlay_workspaces SET approvals=$2::jsonb WHERE draft_id=$1",
      [draft, JSON.stringify({ [h]: "host-wallet", [f]: "friend-wallet" })],
    );
    expect(item((await feed(host)).items, "funding")).toMatchObject({
      needsAction: true,
      detail: expect.stringContaining("6 test USDC"),
    });
    expect(item((await feed(friend)).items, "approval")).toMatchObject({
      needsAction: false,
    });
    await db.query(
      "UPDATE consumer.shared_parlay_workspaces SET entry_address=$2 WHERE draft_id=$1",
      [draft, entry],
    );
    expect(item((await feed(friend)).items, "funding")).toBeUndefined();
    entries.set(entry, {
      address: entry,
      contest: address,
      leader: "host-wallet",
      label: "",
      picks: 0,
      members: ["host-wallet", "friend-wallet"],
      shares: ["6000000", "4000000"],
      fundedMask: 1,
      claimedMask: 0,
      locked: false,
      lockSeq: 0,
      scored: false,
      score: 0,
    });
    expect(item((await feed(friend)).items, "funding")).toMatchObject({
      needsAction: true,
      detail: expect.stringContaining("4 test USDC"),
    });
    await ok(friend, "/account/details", "PATCH", { activityReminders: false });
    expect(item((await feed(friend)).items, "funding")).toBeUndefined();
    await ok(friend, "/account/details", "PATCH", { activityReminders: true });
    entries.set(entry, { ...entries.get(entry)!, fundedMask: 3, locked: true });
    expect(item((await feed(friend)).items, "funding")).toMatchObject({
      needsAction: false,
      detail: expect.stringContaining("is funded"),
    });
    await ok(host, `/groups/${gid}/members/${f}/remove`, "POST", {});
    items = (await feed(friend)).items;
    expect(items.some((i) => i.target?.kind === "slip")).toBe(false);
  });

  it("uses final chain outcomes and paid settlement records, preserves own receipts after removal, and filters other recipients", async () => {
    const host = "settlement-host",
      friend = "settlement-friend",
      other = "settlement-other";
    const { id: gid } = await newGroup(host, "Final room");
    await inviteByToken(host, friend, gid);
    const h = (await identify(host)).id,
      f = (await identify(friend)).id;
    const poolId = randomUUID(),
      address = "pool-" + poolId;
    await db.query(
      `INSERT INTO consumer.market_pools(id,group_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,close_at,confirmed_at)
      VALUES($1,$2,$3,'solana','devnet',$4,$5,1,'host-wallet','Who wins?', 'Rules','Report','Football','standard',now()-interval '1 minute',now())`,
      [poolId, gid, h, chain.programId, address],
    );
    await db.query(
      "INSERT INTO consumer.market_receipts(id,pool_id,user_id,wallet,kind,side,amount,signature) VALUES($1,$2,$3,'friend-wallet','stake','no',5000000,'stake-test')",
      [randomUUID(), poolId, f],
    );
    const now = Math.floor(Date.now() / 1000);
    pools.set(address, { status: "proposed", outcome: "pending" } as ChainPool);
    expect(item((await feed(friend)).items, "result")).toBeUndefined();
    pools.set(address, {
      status: "final",
      outcome: "no",
      finalizedAt: now,
    } as ChainPool);
    expect(item((await feed(friend)).items, "result")).toMatchObject({
      detail: "Final result: NO.",
      target: { kind: "pool", address },
    });
    // Fixture for the independently deployed operations ledger. Verify the real schema in the combined run.
    await pg.exec(`CREATE TABLE consumer.settlement_records(
      id uuid PRIMARY KEY, resource_kind text,resource_id uuid,network text,user_id uuid,recipient text,kind text,
      status text,paid numeric,expected numeric,signature text,paid_at timestamptz,created_at timestamptz DEFAULT now());
      INSERT INTO consumer.migrations(id,checksum) VALUES('ops_0001_chain_transactions','activity-fixture');`);
    const payout = randomUUID();
    await db.query(
      `INSERT INTO consumer.settlement_records(id,resource_kind,resource_id,network,user_id,recipient,kind,status,expected)
      VALUES($1,'pool',$2,'devnet',$3,'friend-wallet','payout','due',10000000)`,
      [payout, poolId, f],
    );
    expect(item((await feed(friend)).items, "payout")).toMatchObject({
      id: `payout:${payout}:pending`,
      target: { kind: "predictions" },
    });
    await ok(friend, "/activity/read", "POST", {
      ids: [`payout:${payout}:pending`],
    });
    await db.query(
      "UPDATE consumer.settlement_records SET status='paid',paid=10000000,signature='paid-test',paid_at=now() WHERE id=$1",
      [payout],
    );
    expect(item((await feed(friend)).items, "payout")).toMatchObject({
      id: `payout:${payout}:paid`,
      readAt: null,
      detail: "Payout confirmed: 10 test USDC.",
      target: { kind: "receipt", signature: "paid-test", network: "devnet" },
    });
    expect(item((await feed(other)).items, "payout")).toBeUndefined();
    await ok(host, `/groups/${gid}/members/${f}/remove`, "POST", {});
    expect(item((await feed(friend)).items, "result")?.target).toEqual({
      kind: "market",
      address,
      network: "devnet",
    });
    expect(item((await feed(friend)).items, "payout")?.target?.kind).toBe(
      "receipt",
    );
    await ok(friend, "/account/details", "PATCH", { payouts: false });
    expect(item((await feed(friend)).items, "payout")).toBeUndefined();
  });
});
