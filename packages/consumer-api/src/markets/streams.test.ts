// Group live streams through the real Hono routes on embedded PostgreSQL, with a fake LiveKit
// and a stubbed chain (no RPC). Auth is injected by the test only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { createConsumerApi } from "../app";
import { migrate, migrationManifest } from "../migrations";
import type { Database, Tx } from "../db";
import { solanaStreams, type LiveKitPort } from "./streams";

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

const tokens: { room: string; identity: string; publish: boolean; data: boolean }[] = [];
const removed: string[] = [];
const closed: string[] = [];
const inRoom = new Map<string, string[]>();
const livekit: LiveKitPort = {
  url: "ws://livekit.test",
  async token(room, identity, _name, grants) {
    tokens.push({ room, identity, ...grants });
    return `tok-${tokens.length}`;
  },
  async participants(room) {
    return inRoom.get(room) ?? [];
  },
  async remove(_room, identity) {
    removed.push(identity);
  },
  async close(room) {
    closed.push(room);
  },
};
let built = 0;
const streams = solanaStreams({
  livekit,
  chain: {
    network: "localnet",
    programId: "Prog1111111111111111111111111111111111111111",
    async poolSummaries(_db, ids) {
      return new Map(
        ids.map((id) => [
          id,
          { id, address: "a", groupId: "g", question: "Wicket this over?", category: "Stream", kind: "live", status: "open", outcome: "pending", closeAt: new Date().toISOString(), yesTotal: "0", noTotal: "0", yesPeople: 0, noPeople: 0, shareUrl: "", roomId: null, createdAt: new Date().toISOString() },
        ]),
      );
    },
    async poolResults(addresses) {
      return addresses.map(() => null);
    },
    async createPool() {
      built += 1;
      return { address: `Pool${built}11111111111111111111111111111111111`, nonce: String(built), transaction: "base64tx" };
    },
  },
});
const appFor = (subject: string | null) =>
  createConsumerApi({ db, origin, authenticate: async () => (subject ? { subject, sessionId: "s" } : null), jobSecret: "job", mountEconomics: streams.mount });
async function api(who: string | null, path: string, method = "GET", data?: unknown) {
  const r = await appFor(who).request("/api/v1" + path, {
    method,
    headers: { origin, "content-type": "application/json" },
    body: method === "GET" ? undefined : JSON.stringify(data ?? {}),
  });
  return { status: r.status, ...(await r.json()) };
}
const WALLET = { namespace: "solana", network: "localnet", address: "7vyKC6cUwvJLRKHWpYj1sNAvWi7snhYd1HVwQ9UXCyQf" };
const ids: Record<string, string> = {};
let publicGroup = "";
let privateGroup = "";
let streamId = "";

beforeAll(async () => {
  await pg.exec("CREATE ROLE consumer_runtime");
  await migrate(db);
  for (const who of ["host", "viewer", "stranger"]) ids[who] = (await api(who, "/me")).data.id;
  await db.query("INSERT INTO consumer.wallet_links(id,user_id,namespace,network,address) VALUES(gen_random_uuid(),$1,'solana','localnet',$2)", [ids.host, WALLET.address]);
  publicGroup = (await api("host", "/groups", "POST", { name: "Stream Club", description: "Watch-alongs", visibility: "public" })).data.id;
  privateGroup = (await api("host", "/groups", "POST", { name: "Inner Circle", description: "Private", visibility: "private" })).data.id;
  await api("viewer", `/groups/${publicGroup}/join`, "POST");
}, 60_000);
afterAll(() => pg.close());

describe("group live streams", () => {
  it("rejects replay streams and their new bets with replay creation disabled", async () => {
    const replayGroup = (await api("host", "/groups", "POST", { name: "Replay guard", visibility: "private" })).data.id;
    const r = await api("host", `/groups/${replayGroup}/streams`, "POST", { title: "REPLAY · scoreboard", wallet: WALLET });
    expect(r.status).toBe(403);
    const created = await api("host", `/groups/${replayGroup}/streams`, "POST", { title: "Temporary stream", wallet: WALLET });
    expect(created.status).toBe(200);
    await db.query("UPDATE consumer.streams SET title='REPLAY · scoreboard' WHERE id=$1", [created.data.id]);
    const count = built;
    expect((await api("host", `/streams/${created.data.id}/bets`, "POST", { question: "Will a wicket fall?", closeInSeconds: 120, wallet: WALLET })).status).toBe(403);
    expect(built).toBe(count);
    expect((await api("host", `/streams/${created.data.id}/end`, "POST")).status).toBe(200);
    tokens.length = 0; closed.length = 0;
  });

  it("lets the group host go live with a publisher token, once per group", async () => {
    const r = await api("host", `/groups/${publicGroup}/streams`, "POST", { title: "Final over watch-along", wallet: WALLET });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.data).toMatchObject({ url: "ws://livekit.test", isHost: true, canChat: true, identity: `u:${ids.host}` });
    expect(tokens.at(-1)).toMatchObject({ publish: true, data: true });
    streamId = r.data.id;
    // Going live announces the stream in the group chat, once.
    const cards = (await db.query<{ kind: string; ref_id: string; meta: { title: string } }>("SELECT kind, ref_id, meta FROM consumer.group_messages WHERE group_id=$1", [publicGroup])).rows;
    expect(cards).toEqual([expect.objectContaining({ kind: "stream", ref_id: streamId, meta: expect.objectContaining({ kind: "stream", title: "Final over watch-along" }) })]);
    // Viewer counts are cached for 5 s, so populate the room before the first read.
    inRoom.set(`sledge-${streamId}`, [`u:${ids.host}`, "g:abc", `u:${ids.viewer}`]);
    const live = await api("viewer", `/groups/${publicGroup}/stream`);
    expect(live.data).toMatchObject({ id: streamId, title: "Final over watch-along", status: "live" });
    const again = await api("host", `/groups/${publicGroup}/streams`, "POST", { title: "Again", wallet: WALLET });
    expect(again.data.id).toBe(streamId);
    expect((await api("viewer", `/groups/${publicGroup}/streams`, "POST", { title: "Me too", wallet: WALLET })).status).toBe(403);
  });

  it("is watchable signed out in a public group: guests subscribe and read chat only", async () => {
    inRoom.set(`sledge-${streamId}`, [`u:${ids.host}`, "g:abc", `u:${ids.viewer}`]);
    const r = await api(null, `/streams/${streamId}`);
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ title: "Final over watch-along", hostName: expect.any(String), status: "live", viewers: 2, isHost: false, canBet: false });
    const guest = await api(null, `/streams/${streamId}/token`, "POST");
    expect(guest.status).toBe(200);
    expect(guest.data.identity).toMatch(/^g:/);
    expect(guest.data.canChat).toBe(false);
    expect(tokens.at(-1)).toMatchObject({ publish: false, data: false });
    const member = await api("viewer", `/streams/${streamId}/token`, "POST");
    expect(member.data).toMatchObject({ identity: `u:${ids.viewer}`, canChat: true, isHost: false });
    expect(tokens.at(-1)).toMatchObject({ publish: false, data: true });
  });

  it("hides private group streams from outsiders", async () => {
    const r = await api("host", `/groups/${privateGroup}/streams`, "POST", { title: "Members only", wallet: WALLET });
    expect((await api(null, `/streams/${r.data.id}`)).status).toBe(404);
    expect((await api("stranger", `/streams/${r.data.id}`)).status).toBe(404);
    expect((await api("host", `/streams/${r.data.id}`)).status).toBe(200);
  });

  it("only the host fires quick bets, and confirmed bets show in the stream", async () => {
    const bet = { question: "Wicket this over?", closeInSeconds: 120, wallet: WALLET };
    expect((await api("viewer", `/streams/${streamId}/bets`, "POST", bet)).status).toBe(403);
    const r = await api("host", `/streams/${streamId}/bets`, "POST", bet);
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.data).toMatchObject({ transaction: "base64tx", faucet: false });
    const row = (await db.query<{ stream_id: string; kind: string }>("SELECT stream_id, kind FROM consumer.market_pools WHERE id=$1", [r.data.id])).rows[0];
    expect(row).toEqual({ stream_id: streamId, kind: "live" });
    expect((await api(null, `/streams/${streamId}`)).data.bets).toEqual([]);
    await db.query("UPDATE consumer.market_pools SET confirmed_at=now() WHERE id=$1", [r.data.id]);
    const after = await api(null, `/streams/${streamId}`);
    expect(after.data.bets.map((b: { id: string }) => b.id)).toEqual([r.data.id]);
    expect(after.data.current?.id).toBe(r.data.id);
    expect((await api("host", `/streams/${streamId}/bets`, "POST", { ...bet, closeInSeconds: 30 })).status).toBe(400);
  });

  it("lets the host remove someone, who can't get back in", async () => {
    expect((await api("viewer", `/streams/${streamId}/remove`, "POST", { userId: ids.host })).status).toBe(403);
    const r = await api("host", `/streams/${streamId}/remove`, "POST", { userId: ids.viewer });
    expect(r.status).toBe(200);
    expect(removed).toContain(`u:${ids.viewer}`);
    expect((await api("viewer", `/streams/${streamId}/token`, "POST")).status).toBe(403);
  });

  it("ends the stream: no more tokens, the room is closed, details stay readable", async () => {
    expect((await api("viewer", `/streams/${streamId}/end`, "POST")).status).toBe(403);
    expect((await api("host", `/streams/${streamId}/end`, "POST")).status).toBe(200);
    expect(closed).toContain(`sledge-${streamId}`);
    expect((await api(null, `/streams/${streamId}/token`, "POST")).status).toBe(409);
    const r = await api(null, `/streams/${streamId}`);
    expect(r.data).toMatchObject({ status: "ended", viewers: 0 });
    expect(r.data.endedAt).toEqual(expect.any(String));
  });
});
