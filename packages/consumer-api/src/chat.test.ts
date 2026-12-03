// Group chat through the real Hono routes on embedded PostgreSQL. Auth is injected by the test only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { createConsumerApi } from "./app";
import { migrate, migrationManifest } from "./migrations";
import type { Database, Tx } from "./db";
import { announceSettled, postCard } from "./chat";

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
const appFor = (subject: string | null) =>
  createConsumerApi({ db, origin, authenticate: async () => (subject ? { subject, sessionId: "s" } : null), jobSecret: "job" });
async function api(who: string | null, path: string, method = "GET", data?: unknown) {
  const r = await appFor(who).request("/api/v1" + path, {
    method,
    headers: { origin, "content-type": "application/json" },
    body: method === "GET" ? undefined : JSON.stringify(data ?? {}),
  });
  return { status: r.status, ...(await r.json()) };
}
const ids: Record<string, string> = {};
let club = ""; // public
let inner = ""; // private
let room = "";

beforeAll(async () => {
  await pg.exec("CREATE ROLE consumer_runtime");
  await migrate(db);
  for (const who of ["host", "viewer", "lurker", "spammer"]) ids[who] = (await api(who, "/me")).data.id;
  club = (await api("host", "/groups", "POST", { name: "Chat Club", description: "Banter", visibility: "public" })).data.id;
  inner = (await api("host", "/groups", "POST", { name: "Inner Circle", description: "Private", visibility: "private" })).data.id;
  await api("viewer", `/groups/${club}/join`, "POST");
  await api("spammer", `/groups/${club}/join`, "POST");
  const g = await api("host", `/groups/${club}/rooms`, "POST", { name: "final-over", description: "Last over calls" });
  room = (g.data.rooms ?? []).find((r: { name: string }) => r.name === "final-over")?.id ?? g.data.id;
}, 60_000);
afterAll(() => pg.close());

describe("group chat", () => {
  it("members post in #general and read it back with author and role", async () => {
    const r = await api("host", `/groups/${club}/messages`, "POST", { body: "  Morning lads 🏏  " });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.data).toMatchObject({ kind: "text", body: "Morning lads 🏏", roomId: null, author: { userId: ids.host, role: "owner" }, canDelete: true });
    const page = await api("viewer", `/groups/${club}/messages`);
    expect(page.status).toBe(200);
    expect(page.data.canPost).toBe(true);
    expect(page.data.messages.map((m: { body: string }) => m.body)).toEqual(["Morning lads 🏏"]);
    expect(page.data.messages[0].canDelete).toBe(false);
    expect(page.data.cursor).toBe(page.data.messages[0].seq);
  });

  it("polls incrementally with after", async () => {
    const first = await api("viewer", `/groups/${club}/messages`);
    await api("viewer", `/groups/${club}/messages`, "POST", { body: "gm" });
    const next = await api("host", `/groups/${club}/messages?after=${first.data.cursor}`);
    expect(next.data.messages.map((m: { body: string; author: { role: string } }) => [m.body, m.author.role])).toEqual([["gm", "member"]]);
    const none = await api("host", `/groups/${club}/messages?after=${next.data.cursor}`);
    expect(none.data.messages).toEqual([]);
    expect(none.data.cursor).toBe(next.data.cursor);
  });

  it("keeps room channels separate from #general", async () => {
    expect(room).toMatch(/[0-9a-f-]{36}/);
    const r = await api("host", `/groups/${club}/messages`, "POST", { body: "Six this over?", roomId: room });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect((await api("viewer", `/groups/${club}/messages?roomId=${room}`)).data.messages.map((m: { body: string }) => m.body)).toEqual(["Six this over?"]);
    expect((await api("viewer", `/groups/${club}/messages`)).data.messages.map((m: { body: string }) => m.body)).not.toContain("Six this over?");
    // A room from another group is not a channel here.
    expect((await api("host", `/groups/${inner}/messages`, "POST", { body: "x", roomId: room })).status).toBe(404);
  });

  it("validates messages", async () => {
    expect((await api("host", `/groups/${club}/messages`, "POST", { body: "   " })).status).toBe(400);
    expect((await api("host", `/groups/${club}/messages`, "POST", { body: "x".repeat(501) })).status).toBe(400);
    expect((await api("host", `/groups/${club}/messages`, "POST", { body: "hi", extra: 1 })).status).toBe(400);
  });

  it("hides private groups, lets anyone signed in read a public one, and only members post", async () => {
    await api("host", `/groups/${inner}/messages`, "POST", { body: "members only" });
    expect((await api("lurker", `/groups/${inner}/messages`)).status).toBe(404);
    expect((await api("lurker", `/groups/${inner}/messages`, "POST", { body: "let me in" })).status).toBe(404);
    const peek = await api("lurker", `/groups/${club}/messages`);
    expect(peek.status).toBe(200);
    expect(peek.data.canPost).toBe(false);
    expect((await api("lurker", `/groups/${club}/messages`, "POST", { body: "hello?" })).status).toBe(403);
    expect((await api(null, `/groups/${club}/messages`)).status).toBe(401);
    expect((await api(null, "/chat/heads")).status).toBe(401);
  });

  it("slows down bursts", async () => {
    for (let i = 0; i < 5; i++) expect((await api("spammer", `/groups/${club}/messages`, "POST", { body: `spam ${i}` })).status).toBe(200);
    const sixth = await api("spammer", `/groups/${club}/messages`, "POST", { body: "spam 5" });
    expect(sixth.status).toBe(429);
    expect(sixth.error.code).toBe("RATE_LIMIT");
  });

  it("lets authors and hosts remove messages, and pollers learn about it", async () => {
    const before = (await api("viewer", `/groups/${club}/messages`)).data.cursor;
    const heckle = (await api("viewer", `/groups/${club}/messages`, "POST", { body: "heckle" })).data;
    const oops = (await api("viewer", `/groups/${club}/messages`, "POST", { body: "oops" })).data;
    expect((await api("spammer", `/messages/${heckle.id}/remove`, "POST")).status).toBe(403);
    expect((await api("viewer", `/messages/${oops.id}/remove`, "POST")).status).toBe(200);
    expect((await api("host", `/messages/${heckle.id}/remove`, "POST")).status).toBe(200);
    expect((await api("host", `/messages/${heckle.id}/remove`, "POST")).status).toBe(404);
    const page = await api("viewer", `/groups/${club}/messages?after=${before}`);
    expect(page.data.messages).toEqual([]);
    expect(page.data.removed).toEqual(expect.arrayContaining([heckle.id, oops.id]));
    expect((await api("viewer", `/groups/${club}/messages`)).data.messages.map((m: { body: string }) => m.body)).not.toContain("heckle");
  });

  it("posts Sledge cards once, and result cards only for announced pools", async () => {
    const pool = async (question: string) => {
      const poolId = randomUUID();
      await db.query(
        `INSERT INTO consumer.market_pools(id,group_id,room_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,close_at)
         VALUES($1,$2,$3,$4,'solana','localnet','Prog',$5,1,'W',$6,'c','s','Cricket','standard',now())`,
        [poolId, club, room, ids.host, "Addr" + poolId.slice(0, 8), question],
      );
      return { id: poolId, address: "Addr" + poolId.slice(0, 8) };
    };
    const announced = await pool("Wicket this over?");
    const silent = await pool("Old pool");
    const card = {
      groupId: club,
      roomId: room,
      kind: "pool" as const,
      refId: announced.id,
      embed: { kind: "pool" as const, question: "Wicket this over?", category: "Cricket", closeAt: new Date().toISOString(), address: announced.address, creatorName: "Host", poolKind: "standard" as const },
    };
    await postCard(db, card);
    await postCard(db, card);
    const roomFeed = (await api("viewer", `/groups/${club}/messages?roomId=${room}`)).data.messages;
    const cards = roomFeed.filter((m: { kind: string }) => m.kind === "pool");
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ author: null, refId: announced.id, embed: { kind: "pool", question: "Wicket this over?" }, canDelete: false });
    const settled = (address: string) => ({ address, outcome: "yes" as const, yesTotal: "5000000", noTotal: "3000000", yesPeople: 1, noPeople: 1 });
    expect(await announceSettled(db, [settled(announced.address), settled(silent.address)])).toBe(1);
    expect(await announceSettled(db, [settled(announced.address)])).toBe(0);
    const wins = (await api("viewer", `/groups/${club}/messages?roomId=${room}`)).data.messages.filter((m: { kind: string }) => m.kind === "win");
    expect(wins).toHaveLength(1);
    expect(wins[0].embed).toMatchObject({ kind: "win", outcome: "yes", question: "Wicket this over?", yesTotal: "5000000" });
  });

  it("reports the newest message and live state per group for the rail", async () => {
    const heads = await api("viewer", "/chat/heads");
    expect(heads.status).toBe(200);
    const mine = heads.data.find((h: { groupId: string }) => h.groupId === club);
    const newest = (await db.query<{ seq: string }>("SELECT max(seq)::text AS seq FROM consumer.group_messages WHERE group_id=$1 AND deleted_at IS NULL", [club])).rows[0]!.seq;
    expect(mine).toEqual({ groupId: club, lastSeq: Number(newest), live: false });
    expect(heads.data.find((h: { groupId: string }) => h.groupId === inner)).toBeUndefined();
    const streamId = randomUUID();
    await db.query(
      `INSERT INTO consumer.streams(id,group_id,host_id,host_wallet,title,room,cluster) VALUES($1,$2,$3,'W','Watch-along',$4,'localnet')`,
      [streamId, club, ids.host, `sledge-${streamId}`],
    );
    expect((await api("viewer", "/chat/heads")).data.find((h: { groupId: string }) => h.groupId === club).live).toBe(true);
  });
});
