import type { Tx } from "../db";
import { LIVE_GROUP_ID } from "./live";

/** Public totals count ordinary confirmed pools and confirmed parlays only.
 * All short-format pools (including scoreboard and match-room replays) are reported separately.
 * Seeded ordinary pools and rehearsals remain included until explicit provenance is available.
 */
export async function marketActivity(db: Tx, network: string) {
  const params = [network, LIVE_GROUP_ID];
  const pools = (await db.query<{ address: string; ordinary: boolean }>(
    `SELECT p.address, (p.kind='standard' AND p.stream_id IS NULL AND p.group_id<>$2) AS ordinary
     FROM consumer.market_pools p WHERE p.cluster=$1 AND p.confirmed_at IS NOT NULL`,
    params,
  )).rows;
  const parlays = (await db.query<{ address: string }>(
    "SELECT address FROM consumer.market_parlays WHERE cluster=$1 AND confirmed_at IS NOT NULL",
    [network],
  )).rows;
  const ordinaryPools = new Set(pools.filter((pool) => pool.ordinary).map((pool) => pool.address));
  const confirmedParlays = new Set(parlays.map((parlay) => parlay.address));
  const [poolReceipts, parlayReceipts] = await Promise.all([
    db.query<{ n: string; volume: string }>(
      `SELECT count(*)::text AS n, COALESCE(sum(r.amount),0)::text AS volume
       FROM consumer.market_receipts r JOIN consumer.market_pools p ON p.id=r.pool_id
       WHERE p.cluster=$1 AND p.confirmed_at IS NOT NULL AND p.kind='standard'
         AND p.stream_id IS NULL AND p.group_id<>$2 AND r.kind='stake'`,
      params,
    ),
    db.query<{ n: string; volume: string }>(
      `SELECT count(*) FILTER (WHERE r.kind='ticket')::text AS n,
       COALESCE(sum(r.amount) FILTER (WHERE r.kind IN ('ticket','fund')),0)::text AS volume
       FROM consumer.market_parlay_receipts r JOIN consumer.market_parlays p ON p.id=r.parlay_id
       WHERE p.cluster=$1 AND p.confirmed_at IS NOT NULL`,
      [network],
    ),
  ]);
  return {
    ordinaryPools, confirmedParlays, excludedPools: pools.length - ordinaryPools.size,
    stakes: Number(poolReceipts.rows[0]?.n ?? 0),
    tickets: Number(parlayReceipts.rows[0]?.n ?? 0),
    volume: (BigInt(poolReceipts.rows[0]?.volume ?? "0") + BigInt(parlayReceipts.rows[0]?.volume ?? "0")).toString(),
  };
}
