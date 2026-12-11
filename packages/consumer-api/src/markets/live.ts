// Engineer A: live match rooms. The keeper opens a Solana pool for each upcoming over (cricket)
// or 10-minute window (football) and proposes its result from the match feed; the existing pool
// keeper then finalizes and pays out. The relayer is creator and resolver of these pools, and they
// live in the public "Sledge Live" group, owned by a system user (migration live_0001).
import { randomUUID } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import type { Hono } from "hono";
import {
  liveStartInput,
  type LiveMarket,
  type LiveMatch,
  type LiveMatchSummary,
  type MarketPoolSummary,
  type Principal,
} from "@vertigo/consumer-contracts";
import type { Database, Tx } from "../db";
import { FIXTURES, plan, replayEnd, replaySlots, replayState, type ReplayConfig, type Slot } from "../live/replay";
import type { SolanaChain } from "./solana/chain";
import { fail, groupBytes, iso, newNonce } from "./util";

export const LIVE_USER_ID = "5ed9e000-0000-4000-8000-000000000001";
export const LIVE_GROUP_ID = "5ed9e000-0000-4000-8000-000000000002";

type Env = { Variables: { actor: Principal | null } };
type MatchRow = {
  id: string;
  sport: "cricket" | "football";
  fixture: string;
  title: string;
  home: string;
  away: string;
  config: ReplayConfig;
  started_at: Date;
  status: "live" | "finished";
};
type MarketRow = {
  match_id: string;
  slot: number;
  question: string;
  close_at: Date;
  resolves_at: Date;
  status: LiveMarket["status"];
  outcome: LiveMarket["outcome"];
  pool_id: string | null;
};

export function solanaLive(opts: {
  chain: SolanaChain;
  network: "devnet" | "localnet";
  jobSecret?: string;
  replayPoolsEnabled?: boolean;
  /** Builds pool summaries (chain-enriched) for the given market_pools ids. */
  poolSummaries: (db: Tx, ids: string[]) => Promise<Map<string, MarketPoolSummary>>;
}) {
  const { chain, network } = opts;
  const now = () => Math.floor(Date.now() / 1000);

  function slotsFor(m: MatchRow) {
    const f = FIXTURES[m.fixture] ?? fail("NOT_FOUND", "Unknown match fixture.");
    return { f: f!, slots: replaySlots(f!, m.config) };
  }

  async function marketsOf(db: Tx, matchIds: string[]): Promise<Map<string, MarketRow[]>> {
    if (!matchIds.length) return new Map();
    const rows = (
      await db.query<MarketRow>(
        `SELECT match_id, slot, question, close_at, resolves_at, status, outcome, pool_id FROM consumer.live_markets
         WHERE match_id = ANY($1::uuid[]) ORDER BY slot`,
        [matchIds],
      )
    ).rows;
    const out = new Map<string, MarketRow[]>();
    for (const r of rows) out.set(r.match_id, [...(out.get(r.match_id) ?? []), r]);
    return out;
  }

  async function build(db: Tx, rows: MatchRow[], full: boolean): Promise<LiveMatch[]> {
    const markets = await marketsOf(db, rows.map((r) => r.id));
    const poolIds = [...markets.values()].flat().map((m) => m.pool_id).filter((x): x is string => !!x);
    const pools = await opts.poolSummaries(db, poolIds);
    const t = now();
    return rows.map((m) => {
      const { f, slots } = slotsFor(m);
      const state = replayState(f, m.config, t);
      const list: LiveMarket[] = (markets.get(m.id) ?? []).map((r) => ({
        slot: r.slot,
        question: r.question,
        closeAt: r.close_at.toISOString(),
        resolvesAt: r.resolves_at.toISOString(),
        status: r.status,
        outcome: r.outcome,
        pool: r.pool_id ? pools.get(r.pool_id) ?? null : null,
      }));
      const current = list.filter((x) => x.status === "open" && Date.parse(x.closeAt) > Date.now()).at(-1) ?? null;
      const upcoming = opts.replayPoolsEnabled ? slots.find((s) => s.opensAt > t) : undefined;
      return {
        ...state,
        id: m.id,
        groupId: LIVE_GROUP_ID,
        startedAt: m.started_at.toISOString(),
        current,
        next: upcoming ? { question: upcoming.question, opensAt: iso(upcoming.opensAt) } : null,
        markets: full ? list.slice().reverse() : [],
      };
    });
  }

  async function summaries(db: Tx, limit = 6): Promise<LiveMatchSummary[]> {
    const rows = (
      await db.query<MatchRow>(
        `SELECT * FROM consumer.live_matches WHERE cluster=$1 AND (status='live' OR created_at > now() - interval '3 hours')
         ORDER BY (status='live') DESC, created_at DESC LIMIT $2`,
        [network, limit],
      )
    ).rows;
    return (await build(db, rows, false)).map(({ next: _n, markets: _m, ...rest }) => rest);
  }

  function mount(app: Hono<Env>, db: Database) {
    app.get("/live/:id", async (c) => {
      const id = c.req.param("id");
      if (!/^[0-9a-f-]{36}$/i.test(id)) fail("NOT_FOUND", "Match not found.");
      const row = (await db.query<MatchRow>("SELECT * FROM consumer.live_matches WHERE id=$1", [id])).rows[0];
      if (!row) fail("NOT_FOUND", "Match not found.");
      const [match] = await build(db, [row!], true);
      return c.json({ ok: true, data: match });
    });

    // Starts a replay room. Protected by the job secret (operators only).
    app.post("/internal/live/start", async (c) => {
      const header = c.req.header("authorization") ?? "";
      if (!opts.jobSecret || header !== "Bearer " + opts.jobSecret) fail("FORBIDDEN", "Not authorized.");
      if (!opts.replayPoolsEnabled) fail("FORBIDDEN", "Replay pools are disabled.");
      const input = liveStartInput.parse(await c.req.json());
      const f = FIXTURES[input.fixture]!;
      const startedAt = input.startAt ? Math.floor(Date.parse(input.startAt) / 1000) : now();
      const config: ReplayConfig = {
        startedAt,
        overSeconds: input.overSeconds,
        secondsPerMinute: input.secondsPerMinute,
        startIndex: input.startIndex,
      };
      const id = randomUUID();
      await db.query(
        `INSERT INTO consumer.live_matches(id,sport,provider,fixture,title,home,away,config,cluster,started_at)
         VALUES($1,$2,'replay',$3,$4,$5,$6,$7::jsonb,$8,to_timestamp($9))`,
        [id, f.sport, f.id, f.title, f.home, f.away, JSON.stringify(config), network, startedAt],
      );
      return c.json({ ok: true, data: { id, endsAt: iso(replayEnd(f, config)) } });
    });
  }

  /** Opens and proposes micro-pools for every running match. Idempotent; safe to run often. */
  async function tick(db: Database) {
    const done: string[] = [];
    const failed: string[] = [];
    const t = now();
    const matches = (await db.query<MatchRow>("SELECT * FROM consumer.live_matches WHERE status='live' AND cluster=$1", [network])).rows;
    const existing = await marketsOf(db, matches.map((m) => m.id));
    for (const m of matches) {
      const { f, slots } = slotsFor(m);
      const have = existing.get(m.id) ?? [];
      const { create, propose } = plan(slots, have, t);
      for (const s of opts.replayPoolsEnabled ? create : []) {
        try {
          await openPool(db, m, f.sport, s);
          done.push(`open ${m.id.slice(0, 8)}:${s.slot}`);
        } catch (e) {
          failed.push(`open ${m.id.slice(0, 8)}:${s.slot}: ${e instanceof Error ? e.message.slice(0, 100) : String(e)}`);
        }
      }
      for (const s of propose) {
        try {
          await proposePool(db, m, s, have);
          done.push(`propose ${m.id.slice(0, 8)}:${s.slot} ${s.outcome}`);
        } catch (e) {
          failed.push(`propose ${m.id.slice(0, 8)}:${s.slot}: ${e instanceof Error ? e.message.slice(0, 100) : String(e)}`);
        }
      }
      const stillOpen = have.filter((h) => (h.status === "open" || h.status === "creating") && !propose.some((p) => p.slot === h.slot));
      if (t > replayEnd(f, m.config) + 5 && !stillOpen.length) {
        await db.query("UPDATE consumer.live_matches SET status='finished' WHERE id=$1", [m.id]);
        done.push(`finish ${m.id.slice(0, 8)}`);
      }
    }
    return { done, failed };
  }

  async function openPool(db: Database, m: MatchRow, sport: "cricket" | "football", s: Slot) {
    // Claim the slot first so overlapping ticks never open two pools for it.
    const claimed = await db.query(
      `INSERT INTO consumer.live_markets(match_id,slot,kind,question,close_at,resolves_at) VALUES($1,$2,'main',$3,to_timestamp($4),to_timestamp($5))
       ON CONFLICT DO NOTHING RETURNING slot`,
      [m.id, s.slot, s.question, s.closesAt, s.resolvesAt],
    );
    if (!claimed.rows.length) return;
    try {
      const nonce = newNonce();
      const relayer = chain.relayer;
      const address = chain.pda.pool(relayer, nonce).toBase58();
      const signature = await chain.send([
        await chain.createPool({
          creator: relayer,
          resolver: relayer,
          nonce,
          kind: "live",
          question: s.question.slice(0, 160),
          groupId: groupBytes(LIVE_GROUP_ID),
          closeAt: s.closesAt,
          objectionSecs: 60,
          resolveWindowSecs: 3600,
          minStake: 1_000_000n,
          maxStake: 50_000_000n,
        }),
      ]);
      const poolId = randomUUID();
      await db.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO consumer.market_pools(id,group_id,room_id,creator_id,chain,cluster,program_id,address,nonce,creator_wallet,question,criteria,source,category,kind,match_ref,close_at,confirmed_at,create_signature)
           VALUES($1,$2,NULL,$3,'solana',$4,$5,$6,$7,$8,$9,$10,$11,$12,'live',$13,to_timestamp($14),now(),$15)`,
          [poolId, LIVE_GROUP_ID, LIVE_USER_ID, network, chain.programId, address, nonce.toString(), relayer.toBase58(), s.question.slice(0, 160),
            s.criteria.slice(0, 500), `${m.title} (replay)`, sport === "cricket" ? "Cricket" : "Football", `${m.id}:${s.slot}`, s.closesAt, signature],
        );
        await tx.query("UPDATE consumer.live_markets SET pool_id=$3, status='open' WHERE match_id=$1 AND slot=$2 AND kind='main'", [m.id, s.slot, poolId]);
      });
    } catch (e) {
      await db.query("DELETE FROM consumer.live_markets WHERE match_id=$1 AND slot=$2 AND kind='main' AND pool_id IS NULL", [m.id, s.slot]);
      throw e;
    }
  }

  async function proposePool(db: Database, m: MatchRow, s: Slot, have: MarketRow[]) {
    const row = have.find((h) => h.slot === s.slot);
    if (!row?.pool_id) return;
    const pool = (await db.query<{ address: string }>("SELECT address FROM consumer.market_pools WHERE id=$1", [row.pool_id])).rows[0];
    if (!pool) return;
    const [p] = await chain.readPools([pool.address]);
    // Nobody can propose before close, and a pool someone already settled is left alone.
    if (p && p.status === "open") await chain.send([await chain.propose(new PublicKey(pool.address), chain.relayer, s.outcome)]);
    await db.query("UPDATE consumer.live_markets SET status='proposed', outcome=$3 WHERE match_id=$1 AND slot=$2 AND kind='main'", [m.id, s.slot, s.outcome]);
  }

  return { mount, tick, summaries };
}
