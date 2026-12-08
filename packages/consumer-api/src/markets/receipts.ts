import type { MarketPoolPoint } from "@vertigo/consumer-contracts";
import type { Tx } from "../db";

/**
 * Running Yes/No totals after each chain-verified stake receipt, oldest first. Totals are summed
 * over every stake; only the latest `limit` points are returned. No user or wallet is exposed.
 */
export async function poolStakeHistory(db: Tx, poolId: string, limit = 200): Promise<MarketPoolPoint[]> {
  const rows = (
    await db.query<{ at: Date; side: "yes" | "no"; amount: string; yes: string; no: string }>(
      `SELECT at, side, amount, yes, no FROM (
         SELECT r.created_at AS at, r.side, r.amount::text AS amount,
           (sum(CASE WHEN r.side='yes' THEN r.amount ELSE 0 END) OVER w)::text AS yes,
           (sum(CASE WHEN r.side='no' THEN r.amount ELSE 0 END) OVER w)::text AS no,
           row_number() OVER w AS n
         FROM consumer.market_receipts r
         WHERE r.pool_id=$1 AND r.kind='stake' AND r.side IS NOT NULL AND r.amount IS NOT NULL
         WINDOW w AS (ORDER BY r.created_at, r.id ROWS UNBOUNDED PRECEDING)
         ORDER BY n DESC LIMIT $2
       ) h ORDER BY n`,
      [poolId, limit],
    )
  ).rows;
  return rows.map((r) => ({ at: new Date(r.at).toISOString(), side: r.side, amount: r.amount, yes: r.yes, no: r.no }));
}

export type OwnedMarketReceipt = {
  id: string;
  pool_id: string;
  address: string;
  group_id: string;
  question: string;
  side: "yes" | "no";
  amount: string;
  signature: string;
  created_at: Date;
  cluster: string;
};

// Entitlement follows the original receipt owner, not the current group membership.
// Only the immutable statement of their own confirmed stake is returned.
export async function ownedMarketReceipts(
  db: Tx,
  userId: string,
  cluster: "devnet" | "localnet",
) {
  return (
    await db.query<OwnedMarketReceipt>(
      `SELECT r.id,r.pool_id,p.address,p.group_id,p.question,r.side,r.amount::text AS amount,r.signature,r.created_at,p.cluster
     FROM consumer.market_receipts r JOIN consumer.market_pools p ON p.id=r.pool_id
     WHERE r.user_id=$1 AND p.cluster=$2 AND r.kind='stake' ORDER BY r.created_at DESC LIMIT 100`,
      [userId, cluster],
    )
  ).rows;
}

export type OwnedParlayReceipt = {
  id: string;
  parlay_id: string;
  address: string;
  group_id: string;
  title: string;
  kind: "ticket" | "fund";
  entry: string | null;
  amount: string;
  signature: string;
  created_at: Date;
};

export async function ownedParlayReceipts(
  db: Tx,
  userId: string,
  cluster: "devnet" | "localnet",
) {
  return (
    await db.query<OwnedParlayReceipt>(
      `SELECT r.id,r.parlay_id,p.address,p.group_id,p.title,r.kind,r.entry,r.amount::text AS amount,r.signature,r.created_at
     FROM consumer.market_parlay_receipts r JOIN consumer.market_parlays p ON p.id=r.parlay_id
     WHERE r.user_id=$1 AND p.cluster=$2 AND r.kind IN ('ticket','fund') ORDER BY r.created_at DESC LIMIT 100`,
      [userId, cluster],
    )
  ).rows;
}
