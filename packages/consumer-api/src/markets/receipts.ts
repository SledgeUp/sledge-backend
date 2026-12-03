import type { Tx } from "../db";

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
