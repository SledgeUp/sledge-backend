// Group chat: Discord-style text channels for each group. `#general` is the group-wide channel
// (room_id NULL); every group room is its own channel. Members post text; Sledge posts cards when
// a pool or parlay is confirmed, a host goes live, or a pool settles. Reads never take row locks
// and never touch the chain, because every open channel polls every few seconds.
import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import {
  ConsumerError,
  chatPostInput,
  chatReadQuery,
  id,
  type ChatEmbed,
  type ChatHead,
  type ChatKind,
  type ChatMessage,
  type ChatPage,
  type Principal,
} from "@vertigo/consumer-contracts";
import type { Database, Tx } from "./db";
import { rate } from "./social";

type Env = { Variables: { actor: Principal | null } };
type Role = "owner" | "host" | "member";
type MessageRow = {
  id: string;
  seq: string | number;
  group_id: string;
  room_id: string | null;
  user_id: string | null;
  kind: ChatKind;
  body: string;
  ref_id: string | null;
  meta: unknown;
  created_at: Date | string;
  display_name: string | null;
  role: Role | null;
};

const fail = (code: ConstructorParameters<typeof ConsumerError>[0], message: string): never => {
  throw new ConsumerError(code, message);
};
const BURST_WINDOW = "10 seconds";
const BURST_LIMIT = 5;
const HOURLY_LIMIT = 600;

/** The group's visibility and the actor's active role, without locking anything. */
async function access(db: Tx, groupId: string, userId: string) {
  return (
    await db.query<{ visibility: "public" | "private"; role: Role | null }>(
      `SELECT g.visibility, m.role FROM consumer.groups g
       LEFT JOIN consumer.memberships m ON m.group_id=g.id AND m.user_id=$2 AND m.active
       WHERE g.id=$1`,
      [groupId, userId],
    )
  ).rows[0];
}

async function readable(db: Tx, groupId: string, userId: string) {
  const a = await access(db, groupId, userId);
  if (!a || (a.visibility === "private" && !a.role)) fail("NOT_FOUND", "Group not found.");
  return a!;
}

const SELECT_MESSAGE = `SELECT m.id, m.seq, m.group_id, m.room_id, m.user_id, m.kind, m.body, m.ref_id, m.meta, m.created_at,
  u.display_name, ms.role
  FROM consumer.group_messages m
  LEFT JOIN consumer.users u ON u.id=m.user_id
  LEFT JOIN consumer.memberships ms ON ms.group_id=m.group_id AND ms.user_id=m.user_id AND ms.active`;

function toMessage(r: MessageRow, viewer: { userId: string; role: Role | null }): ChatMessage {
  const embed = r.kind === "text" || !r.meta || typeof r.meta !== "object" || !("kind" in r.meta) ? null : (r.meta as ChatEmbed);
  return {
    id: r.id,
    seq: Number(r.seq),
    groupId: r.group_id,
    roomId: r.room_id,
    kind: r.kind,
    author: r.user_id ? { userId: r.user_id, displayName: r.display_name ?? "Member", role: r.role } : null,
    body: r.body,
    refId: r.ref_id,
    embed,
    createdAt: new Date(r.created_at).toISOString(),
    canDelete: (!!r.user_id && r.user_id === viewer.userId) || viewer.role === "owner" || viewer.role === "host",
  };
}

/**
 * Post a Sledge card into a group channel, inside the caller's transaction. Each (kind, ref) posts
 * once, so receipts that are retried or confirmed twice never duplicate a card.
 */
export async function postCard(
  tx: Tx,
  card: { groupId: string; roomId: string | null; kind: Exclude<ChatKind, "text">; refId: string; embed: ChatEmbed; body?: string },
) {
  await tx.query(
    `INSERT INTO consumer.group_messages(id,group_id,room_id,user_id,kind,body,ref_id,meta)
     VALUES($1,$2,$3,NULL,$4,$5,$6,$7::jsonb)
     ON CONFLICT (kind, ref_id) WHERE ref_id IS NOT NULL DO NOTHING`,
    [randomUUID(), card.groupId, card.roomId, card.kind, (card.body ?? "").slice(0, 500), card.refId, JSON.stringify(card.embed)],
  );
}

export type SettledPool = {
  address: string;
  outcome: "yes" | "no" | "void";
  yesTotal: string;
  noTotal: string;
  yesPeople: number;
  noPeople: number;
};

/**
 * Announce settled pools in chat. Only pools that were announced when they opened get a result
 * card, so shipping this never floods groups with old results (and stream/live-room bets, which
 * have no opening card, stay out of the group feed).
 */
export async function announceSettled(db: Database, finals: SettledPool[]) {
  if (finals.length === 0) return 0;
  const byAddress = new Map(finals.map((f) => [f.address, f]));
  const rows = (
    await db.query<{ id: string; address: string; group_id: string; room_id: string | null; question: string }>(
      `SELECT p.id, p.address, p.group_id, p.room_id, p.question FROM consumer.market_pools p
       WHERE p.address = ANY($1::text[])
         AND EXISTS (SELECT 1 FROM consumer.group_messages m WHERE m.kind='pool' AND m.ref_id=p.id)
         AND NOT EXISTS (SELECT 1 FROM consumer.group_messages m WHERE m.kind='win' AND m.ref_id=p.id)`,
      [[...byAddress.keys()]],
    )
  ).rows;
  for (const r of rows) {
    const f = byAddress.get(r.address)!;
    await postCard(db, {
      groupId: r.group_id,
      roomId: r.room_id,
      kind: "win",
      refId: r.id,
      embed: { kind: "win", question: r.question, outcome: f.outcome, yesTotal: f.yesTotal, noTotal: f.noTotal, yesPeople: f.yesPeople, noPeople: f.noPeople },
    });
  }
  return rows.length;
}

export function mountChat(app: Hono<Env>, db: Database) {
  const actorOf = (c: { get: (k: "actor") => Principal | null }) => c.get("actor") ?? fail("AUTH_REQUIRED", "Sign in to continue.");

  app.get("/groups/:groupId/messages", async (c) => {
    const actor = actorOf(c);
    const groupId = id.parse(c.req.param("groupId"));
    const q = chatReadQuery.parse(c.req.query());
    const a = await readable(db, groupId, actor.userId);
    const roomId = q.roomId ?? null;
    const viewer = { userId: actor.userId, role: a.role };
    const limit = q.limit ?? (q.after === undefined ? 50 : 100);
    const channel = `m.group_id=$1 AND m.room_id IS NOT DISTINCT FROM $2::uuid AND m.deleted_at IS NULL`;
    const rows =
      q.after === undefined
        ? (await db.query<MessageRow>(`${SELECT_MESSAGE} WHERE ${channel} ORDER BY m.seq DESC LIMIT $3`, [groupId, roomId, limit])).rows.reverse()
        : (await db.query<MessageRow>(`${SELECT_MESSAGE} WHERE ${channel} AND m.seq > $3 ORDER BY m.seq ASC LIMIT $4`, [groupId, roomId, q.after, limit])).rows;
    const removed =
      q.after === undefined
        ? []
        : (
            await db.query<{ id: string }>(
              `SELECT id FROM consumer.group_messages WHERE group_id=$1 AND room_id IS NOT DISTINCT FROM $2::uuid
               AND deleted_at > now() - interval '2 minutes'`,
              [groupId, roomId],
            )
          ).rows.map((r) => r.id);
    const messages = rows.map((r) => toMessage(r, viewer));
    const data: ChatPage = {
      messages,
      removed,
      cursor: Math.max(q.after ?? 0, ...messages.map((m) => m.seq)),
      canPost: !!a.role,
    };
    return c.json({ ok: true, data });
  });

  app.post("/groups/:groupId/messages", async (c) => {
    const actor = actorOf(c);
    const groupId = id.parse(c.req.param("groupId"));
    const input = chatPostInput.parse(await c.req.json());
    const data = await db.transaction(async (tx) => {
      const a = await readable(tx, groupId, actor.userId);
      if (!a.role) fail("FORBIDDEN", "Join this group to chat.");
      if (input.roomId) {
        const room = (await tx.query("SELECT 1 FROM consumer.rooms WHERE id=$1 AND group_id=$2", [input.roomId, groupId])).rows[0];
        if (!room) fail("NOT_FOUND", "Channel not found.");
      }
      const recent = (
        await tx.query<{ n: string | number }>(
          `SELECT count(*) AS n FROM consumer.group_messages WHERE user_id=$1 AND created_at > now() - interval '${BURST_WINDOW}'`,
          [actor.userId],
        )
      ).rows[0];
      if (Number(recent?.n ?? 0) >= BURST_LIMIT) fail("RATE_LIMIT", "Slow down a little: too many messages at once.");
      await rate(tx, actor, "chat-post", HOURLY_LIMIT);
      const messageId = randomUUID();
      await tx.query(
        `INSERT INTO consumer.group_messages(id,group_id,room_id,user_id,kind,body) VALUES($1,$2,$3,$4,'text',$5)`,
        [messageId, groupId, input.roomId, actor.userId, input.body],
      );
      const row = (await tx.query<MessageRow>(`${SELECT_MESSAGE} WHERE m.id=$1`, [messageId])).rows[0]!;
      return toMessage(row, { userId: actor.userId, role: a.role });
    });
    return c.json({ ok: true, data });
  });

  app.post("/messages/:id/remove", async (c) => {
    const actor = actorOf(c);
    const messageId = id.parse(c.req.param("id"));
    await db.transaction(async (tx) => {
      const row = (
        await tx.query<{ group_id: string; user_id: string | null }>(
          "SELECT group_id, user_id FROM consumer.group_messages WHERE id=$1 AND deleted_at IS NULL",
          [messageId],
        )
      ).rows[0];
      if (!row) fail("NOT_FOUND", "Message not found.");
      const a = await readable(tx, row!.group_id, actor.userId);
      const mine = row!.user_id === actor.userId;
      if (!mine && a.role !== "owner" && a.role !== "host") fail("FORBIDDEN", "Only the author or a group host can remove this.");
      await tx.query("UPDATE consumer.group_messages SET deleted_at=now(), body='' WHERE id=$1", [messageId]);
    });
    return c.json({ ok: true, data: { id: messageId, removed: true } });
  });

  // Rail badges: the newest message in each of my groups and whether someone is live there.
  app.get("/chat/heads", async (c) => {
    const actor = actorOf(c);
    const rows = (
      await db.query<{ group_id: string; last_seq: string | number | null; live: boolean }>(
        `SELECT ms.group_id,
           (SELECT max(gm.seq) FROM consumer.group_messages gm WHERE gm.group_id=ms.group_id AND gm.deleted_at IS NULL) AS last_seq,
           EXISTS (SELECT 1 FROM consumer.streams s WHERE s.group_id=ms.group_id AND s.status='live') AS live
         FROM consumer.memberships ms WHERE ms.user_id=$1 AND ms.active`,
        [actor.userId],
      )
    ).rows;
    const data: ChatHead[] = rows.map((r) => ({ groupId: r.group_id, lastSeq: Number(r.last_seq ?? 0), live: !!r.live }));
    return c.json({ ok: true, data });
  });
}
