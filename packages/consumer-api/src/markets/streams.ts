// Engineer A: group live streams. A group owner or host goes live (LiveKit WebRTC from the
// browser), fires quick bets that viewers back without leaving the stream, and resolves them on
// stream. Video, chat and reactions travel through LiveKit; money only moves in Solana
// transactions the wallets sign. Chain access is injected so routes can be tested without RPC.
import { randomUUID } from "node:crypto";
import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import type { Hono } from "hono";
import {
  streamBetInput,
  streamRemoveInput,
  streamStartInput,
  type MarketPoolSummary,
  type MarketStream,
  type Principal,
  type StreamStart,
  type StreamSummary,
  type StreamToken,
} from "@vertigo/consumer-contracts";
import type { Database, Tx } from "../db";
import { socialAccess } from "../social";
import { standings, type StreamPool } from "./streams-math";
import { fail } from "./util";
import { postCard } from "../chat";

type Env = { Variables: { actor: Principal | null } };

/** What the module needs from LiveKit: room tokens, who is in a room, removing someone, closing. */
export type LiveKitPort = {
  url: string;
  token(room: string, identity: string, name: string, grants: { publish: boolean; data: boolean }): Promise<string>;
  participants(room: string): Promise<string[]>;
  remove(room: string, identity: string): Promise<void>;
  close(room: string): Promise<void>;
};

export function liveKit(cfg: { url: string; apiKey: string; apiSecret: string; serverUrl?: string }): LiveKitPort {
  const http = cfg.serverUrl ?? cfg.url.replace(/^ws(s?):/, "http$1:");
  const rooms = new RoomServiceClient(http, cfg.apiKey, cfg.apiSecret);
  return {
    url: cfg.url,
    async token(room, identity, name, grants) {
      const at = new AccessToken(cfg.apiKey, cfg.apiSecret, { identity, name, ttl: 6 * 3600 });
      at.addGrant({ roomJoin: true, room, canSubscribe: true, canPublish: grants.publish, canPublishData: grants.data });
      return at.toJwt();
    },
    async participants(room) {
      try {
        return (await rooms.listParticipants(room)).map((p) => p.identity);
      } catch {
        return [];
      }
    },
    async remove(room, identity) {
      await rooms.removeParticipant(room, identity).catch(() => undefined);
    },
    async close(room) {
      await rooms.deleteRoom(room).catch(() => undefined);
    },
  };
}

/** Chain-backed pieces, supplied by the Solana markets module (or stubs in tests). */
export type StreamChain = {
  network: string;
  programId: string;
  poolSummaries(db: Tx, ids: string[]): Promise<Map<string, MarketPoolSummary>>;
  /** Settlement detail per pool address: settlement, outcome, totals, fee. */
  poolResults(addresses: string[]): Promise<({ settlement: string; outcome: string; yesTotal: string; noTotal: string; feeBps: number } | null)[]>;
  /** Builds the sponsored create-pool transaction the host signs. */
  createPool(input: { creator: string; question: string; groupId: string; closeAt: number }): Promise<{ address: string; nonce: string; transaction: string }>;
};

type StreamRow = {
  id: string;
  group_id: string;
  host_id: string;
  host_wallet: string;
  title: string;
  room: string;
  status: "live" | "ended";
  started_at: Date;
  ended_at: Date | null;
  peak_viewers: number;
  group_name: string;
  visibility: "public" | "private";
  host_name: string;
};

const SELECT_STREAM = `SELECT s.*, g.name AS group_name, g.visibility, u.display_name AS host_name
  FROM consumer.streams s JOIN consumer.groups g ON g.id=s.group_id JOIN consumer.users u ON u.id=s.host_id`;

const identityOf = (userId: string) => `u:${userId}`;

export function solanaStreams(opts: { livekit: LiveKitPort; chain: StreamChain; replayPoolsEnabled?: boolean }) {
  const { livekit, chain } = opts;
  const guestLimit = new Map<string, { count: number; reset: number }>();
  const viewerCache = new Map<string, { at: number; n: number }>();

  async function streamRow(db: Tx, id: string): Promise<StreamRow> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) fail("NOT_FOUND", "Stream not found.");
    const r = (await db.query<StreamRow>(`${SELECT_STREAM} WHERE s.id=$1`, [id])).rows[0];
    return r ?? fail("NOT_FOUND", "Stream not found.");
  }

  /** Public streams are readable by anyone; private ones need group.read (404 otherwise). */
  async function canRead(db: Database, actor: Principal | null, s: StreamRow) {
    if (s.visibility === "public") return;
    if (!actor) fail("NOT_FOUND", "Stream not found.");
    await db.transaction((tx) => socialAccess.authorize(tx, actor!, "group.read", s.group_id));
  }

  async function viewers(s: StreamRow) {
    if (s.status !== "live") return 0;
    const hit = viewerCache.get(s.id);
    if (hit && Date.now() - hit.at < 5000) return hit.n;
    const n = (await livekit.participants(s.room)).filter((i) => i !== identityOf(s.host_id)).length;
    viewerCache.set(s.id, { at: Date.now(), n });
    return n;
  }

  async function bets(db: Tx, streamIds: string[]) {
    if (!streamIds.length) return new Map<string, { id: string; address: string; question: string }[]>();
    const rows = (
      await db.query<{ id: string; stream_id: string; address: string; question: string }>(
        `SELECT id, stream_id, address, question FROM consumer.market_pools WHERE stream_id = ANY($1::uuid[]) AND confirmed_at IS NOT NULL ORDER BY created_at DESC`,
        [streamIds],
      )
    ).rows;
    const out = new Map<string, { id: string; address: string; question: string }[]>();
    for (const r of rows) out.set(r.stream_id, [...(out.get(r.stream_id) ?? []), r]);
    return out;
  }

  async function summaries(db: Database, limit = 12): Promise<StreamSummary[]> {
    const rows = (
      await db.query<StreamRow>(
        `${SELECT_STREAM} WHERE s.status='live' AND g.visibility='public' AND s.cluster=$1 ORDER BY s.started_at DESC LIMIT $2`,
        [chain.network, limit],
      )
    ).rows;
    const byStream = await bets(db, rows.map((r) => r.id));
    const summaryMap = await chain.poolSummaries(db, [...byStream.values()].flat().slice(0, 60).map((b) => b.id));
    return Promise.all(rows.map(async (s) => summarize(s, await viewers(s), (byStream.get(s.id) ?? []).map((b) => summaryMap.get(b.id)).filter(Boolean) as MarketPoolSummary[])));
  }

  function summarize(s: StreamRow, n: number, list: MarketPoolSummary[]): StreamSummary {
    return {
      id: s.id,
      groupId: s.group_id,
      groupName: s.group_name,
      title: s.title,
      hostName: s.host_name,
      status: s.status,
      startedAt: s.started_at.toISOString(),
      viewers: n,
      current: list.find((p) => p.status === "open") ?? null,
    };
  }

  async function detail(db: Database, actor: Principal | null, s: StreamRow): Promise<MarketStream> {
    const list = (await bets(db, [s.id])).get(s.id) ?? [];
    const [summaryMap, results, n] = await Promise.all([
      chain.poolSummaries(db, list.map((b) => b.id)),
      chain.poolResults(list.map((b) => b.address)),
      viewers(s),
    ]);
    const stakes = list.length
      ? (
          await db.query<{ pool_id: string; user_id: string; display_name: string; side: "yes" | "no"; amount: string }>(
            `SELECT r.pool_id, r.user_id, u.display_name, r.side, r.amount::text AS amount FROM consumer.market_receipts r
             JOIN consumer.users u ON u.id=r.user_id WHERE r.pool_id = ANY($1::uuid[]) AND r.kind='stake'`,
            [list.map((b) => b.id)],
          )
        ).rows
      : [];
    const pools: StreamPool[] = list
      .map((b, i) => (results[i] ? { id: b.id, question: b.question, ...results[i]! } : null))
      .filter((x): x is StreamPool => !!x);
    const { leaderboard, wins } = standings(
      pools,
      stakes.map((r) => ({ poolId: r.pool_id, userId: r.user_id, label: r.display_name, side: r.side, amount: r.amount })),
    );
    if (n > s.peak_viewers) await db.query("UPDATE consumer.streams SET peak_viewers=$2 WHERE id=$1 AND peak_viewers<$2", [s.id, n]);
    const betSummaries = list.map((b) => summaryMap.get(b.id)).filter(Boolean) as MarketPoolSummary[];
    let canBet = false;
    if (actor) {
      const member = await db.query("SELECT 1 FROM consumer.memberships WHERE group_id=$1 AND user_id=$2 AND active", [s.group_id, actor.userId]);
      canBet = member.rows.length > 0 || s.visibility === "public";
    }
    return {
      ...summarize(s, n, betSummaries),
      endedAt: s.ended_at ? s.ended_at.toISOString() : null,
      isHost: actor?.userId === s.host_id,
      canBet,
      bets: betSummaries,
      leaderboard,
      wins,
    };
  }

  async function displayName(db: Tx, userId: string) {
    return (await db.query<{ display_name: string }>("SELECT display_name FROM consumer.users WHERE id=$1", [userId])).rows[0]?.display_name ?? "Member";
  }

  function mount(app: Hono<Env>, db: Database) {
    const actorOf = (c: { get: (k: "actor") => Principal | null }) => c.get("actor") ?? fail("AUTH_REQUIRED", "Sign in to continue.");

    app.post("/groups/:groupId/streams", async (c) => {
      const actor = actorOf(c);
      const groupId = c.req.param("groupId");
      const input = streamStartInput.parse(await c.req.json());
      if (!opts.replayPoolsEnabled && /^replay\b/i.test(input.title.trim())) fail("FORBIDDEN", "Replay streams are disabled.");
      const { id, room } = await db.transaction(async (tx) => {
        await socialAccess.authorize(tx, actor, "market.publish", groupId);
        await socialAccess.authorizeWallet(tx, actor, { namespace: "solana", network: chain.network, address: input.wallet.address });
        const live = (await tx.query<{ id: string; room: string; host_id: string }>("SELECT id, room, host_id FROM consumer.streams WHERE group_id=$1 AND status='live'", [groupId])).rows[0];
        if (live) {
          if (live.host_id !== actor.userId) fail("CONFLICT", "Someone in this group is already live. Join their stream.");
          return { id: live.id, room: live.room };
        }
        const streamId = randomUUID();
        await tx.query(
          `INSERT INTO consumer.streams(id,group_id,host_id,host_wallet,title,room,cluster) VALUES($1,$2,$3,$4,$5,$6,$7)`,
          [streamId, groupId, actor.userId, input.wallet.address, input.title, `sledge-${streamId}`, chain.network],
        );
        await postCard(tx, {
          groupId,
          roomId: null,
          kind: "stream",
          refId: streamId,
          embed: { kind: "stream", title: input.title, hostName: await displayName(tx, actor.userId) },
        });
        return { id: streamId, room: `sledge-${streamId}` };
      });
      const identity = identityOf(actor.userId);
      const data: StreamStart = {
        id,
        url: livekit.url,
        token: await livekit.token(room, identity, await displayName(db, actor.userId), { publish: true, data: true }),
        identity,
        canChat: true,
        isHost: true,
      };
      return c.json({ ok: true, data });
    });

    // The group's live stream, if any (group page banner).
    app.get("/groups/:groupId/stream", async (c) => {
      const actor = actorOf(c);
      const groupId = c.req.param("groupId");
      await db.transaction((tx) => socialAccess.authorize(tx, actor, "group.read", groupId));
      const row = (await db.query<StreamRow>(`${SELECT_STREAM} WHERE s.group_id=$1 AND s.status='live'`, [groupId])).rows[0];
      if (!row) return c.json({ ok: true, data: null });
      const list = (await bets(db, [row.id])).get(row.id) ?? [];
      const summaryMap = await chain.poolSummaries(db, list.slice(0, 5).map((b) => b.id));
      const data: StreamSummary = summarize(row, await viewers(row), list.map((b) => summaryMap.get(b.id)).filter(Boolean) as MarketPoolSummary[]);
      return c.json({ ok: true, data });
    });

    app.post("/streams/:id/end", async (c) => {
      const actor = actorOf(c);
      const s = await streamRow(db, c.req.param("id"));
      if (s.host_id !== actor.userId) fail("FORBIDDEN", "Only the host can end the stream.");
      await db.query("UPDATE consumer.streams SET status='ended', ended_at=COALESCE(ended_at, now()) WHERE id=$1", [s.id]);
      await livekit.close(s.room);
      return c.json({ ok: true, data: { id: s.id, status: "ended" } });
    });

    app.get("/streams/:id", async (c) => {
      const actor = c.get("actor");
      const s = await streamRow(db, c.req.param("id"));
      await canRead(db, actor, s);
      return c.json({ ok: true, data: await detail(db, actor, s) });
    });

    // Viewers (signed in or guests) get a room token. Guests can watch and read chat only.
    app.post("/streams/:id/token", async (c) => {
      const actor = c.get("actor");
      const s = await streamRow(db, c.req.param("id"));
      await canRead(db, actor, s);
      if (s.status !== "live") fail("CONFLICT", "This stream has ended.");
      let identity: string;
      let name: string;
      let canChat = false;
      const isHost = actor?.userId === s.host_id;
      if (actor) {
        const banned = await db.query("SELECT 1 FROM consumer.stream_bans WHERE stream_id=$1 AND user_id=$2", [s.id, actor.userId]);
        if (banned.rows.length) fail("FORBIDDEN", "The host removed you from this stream.");
        identity = identityOf(actor.userId);
        name = await displayName(db, actor.userId);
        canChat = true;
      } else {
        const ip = c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
        const now = Date.now();
        const hit = guestLimit.get(ip);
        if (!hit || hit.reset <= now) guestLimit.set(ip, { count: 1, reset: now + 60_000 });
        else if (++hit.count > 30) fail("RATE_LIMIT", "Too many requests. Try again in a minute.");
        identity = `g:${randomUUID().slice(0, 12)}`;
        name = "Guest";
      }
      const data: StreamToken = {
        url: livekit.url,
        token: await livekit.token(s.room, identity, name, { publish: isHost, data: canChat }),
        identity,
        canChat,
        isHost,
      };
      return c.json({ ok: true, data });
    });

    // The host fires a quick bet: a short pool linked to the stream, resolved by the host.
    app.post("/streams/:id/bets", async (c) => {
      const actor = actorOf(c);
      const input = streamBetInput.parse(await c.req.json());
      const s = await streamRow(db, c.req.param("id"));
      if (s.host_id !== actor.userId) fail("FORBIDDEN", "Only the host can fire bets.");
      if (!opts.replayPoolsEnabled && /^replay\b/i.test(s.title.trim())) fail("FORBIDDEN", "Replay pools are disabled.");
      if (s.status !== "live") fail("CONFLICT", "This stream has ended.");
      const closeAt = Math.floor(Date.now() / 1000) + input.closeInSeconds;
      const poolId = randomUUID();
      const built = await chain.createPool({ creator: input.wallet.address, question: input.question, groupId: s.group_id, closeAt });
      await db.transaction(async (tx) => {
        await socialAccess.authorize(tx, actor, "market.publish", s.group_id);
        await socialAccess.authorizeWallet(tx, actor, { namespace: "solana", network: chain.network, address: input.wallet.address });
        await tx.query(
          `INSERT INTO consumer.market_pools(id,group_id,room_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,match_ref,close_at,stream_id)
           VALUES($1,$2,NULL,$3,'solana',$4,$5,$6,$7,$8,$9,$10,$11,'Stream','live',NULL,to_timestamp($12),$13)`,
          [poolId, s.group_id, actor.userId, chain.network, chain.programId, built.address, built.nonce, input.wallet.address, input.question,
            `Called by ${s.host_name} on stream after it happens. Anyone who staked can object during the window; disputes go to the Sledge arbiter.`,
            `${s.host_name}'s live stream`, closeAt, s.id],
        );
      });
      return c.json({ ok: true, data: { id: poolId, address: built.address, transaction: built.transaction, faucet: false } });
    });

    app.post("/streams/:id/remove", async (c) => {
      const actor = actorOf(c);
      const input = streamRemoveInput.parse(await c.req.json());
      const s = await streamRow(db, c.req.param("id"));
      if (s.host_id !== actor.userId) fail("FORBIDDEN", "Only the host can remove people.");
      if (input.userId === s.host_id) fail("INVALID_INPUT", "You can't remove yourself.");
      await db.query("INSERT INTO consumer.stream_bans(stream_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [s.id, input.userId]);
      await livekit.remove(s.room, identityOf(input.userId));
      return c.json({ ok: true, data: { removed: input.userId } });
    });
  }

  return { mount, summaries };
}
