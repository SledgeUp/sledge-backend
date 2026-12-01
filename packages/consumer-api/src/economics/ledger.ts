// Engineer A: double-entry ledger, idempotent commands and sandbox funding. The economics
// service is the sole monetary authority; every balance change is a balanced journal.
import { createHash, randomUUID } from "node:crypto";
import { ConsumerError, type Principal } from "@vertigo/consumer-contracts";
import type { Tx } from "../db";

export const ASSET = "sandbox-credit";
export const ENVIRONMENT = "sandbox";
export const UNIT = 1_000_000n;
export const GRANT = 1000n * UNIT;

export type AccountKind =
  | "user_available"
  | "user_reserved"
  | "pool_pot"
  | "contest_pot"
  | "contest_sponsor"
  | "fees"
  | "rounding"
  | "issuance"
  | "venue_clearing";
// Only external counterparties may go negative.
const MAY_GO_NEGATIVE = new Set<AccountKind>(["issuance", "venue_clearing"]);

export const fail = (code: ConstructorParameters<typeof ConsumerError>[0], message: string): never => {
  throw new ConsumerError(code, message);
};

export async function account(tx: Tx, kind: AccountKind, ownerId: string | null = null, refId: string | null = null): Promise<string> {
  await tx.query(
    `INSERT INTO consumer.econ_accounts(id,kind,asset,environment,owner_id,ref_id) VALUES($1,$2,$3,$4,$5,$6)
     ON CONFLICT (kind,asset,environment,owner_id,ref_id) DO NOTHING`,
    [randomUUID(), kind, ASSET, ENVIRONMENT, ownerId, refId],
  );
  const row = (
    await tx.query<{ id: string }>(
      `SELECT id FROM consumer.econ_accounts WHERE kind=$1 AND asset=$2 AND environment=$3 AND owner_id IS NOT DISTINCT FROM $4 AND ref_id IS NOT DISTINCT FROM $5`,
      [kind, ASSET, ENVIRONMENT, ownerId, refId],
    )
  ).rows[0];
  await tx.query("INSERT INTO consumer.econ_balances(account_id) VALUES($1) ON CONFLICT DO NOTHING", [row!.id]);
  return row!.id;
}

export type Leg = { account: string; amount: bigint };

/**
 * Post one balanced journal. Balances are locked in account-id order (deadlock-free lock order),
 * then checked so that no user, pot or fee account goes negative.
 */
export async function post(
  tx: Tx,
  meta: { reason: string; refKind: string | null; refId: string | null; actorId: string | null },
  legs: Leg[],
): Promise<string> {
  const nonZero = legs.filter((l) => l.amount !== 0n);
  if (!nonZero.length) return "";
  if (nonZero.reduce((a, l) => a + l.amount, 0n) !== 0n) throw new Error("Unbalanced journal: " + meta.reason);
  const merged = new Map<string, bigint>();
  for (const l of nonZero) merged.set(l.account, (merged.get(l.account) ?? 0n) + l.amount);
  const ids = [...merged.keys()].sort();
  const rows = (
    await tx.query<{ account_id: string; balance: string; kind: AccountKind }>(
      `SELECT b.account_id, b.balance::text AS balance, a.kind FROM consumer.econ_balances b JOIN consumer.econ_accounts a ON a.id=b.account_id
       WHERE b.account_id = ANY($1::uuid[]) ORDER BY b.account_id FOR UPDATE OF b`,
      [ids],
    )
  ).rows;
  if (rows.length !== ids.length) throw new Error("Unknown ledger account");
  for (const r of rows) {
    const next = BigInt(r.balance) + merged.get(r.account_id)!;
    if (next < 0n && !MAY_GO_NEGATIVE.has(r.kind))
      fail("CONFLICT", r.kind === "user_available" ? "Not enough credits for this." : "Ledger balance would go negative.");
  }
  const journal = randomUUID();
  await tx.query(`INSERT INTO consumer.econ_journal(id,reason,ref_kind,ref_id,actor_id) VALUES($1,$2,$3,$4,$5)`, [
    journal,
    meta.reason,
    meta.refKind,
    meta.refId,
    meta.actorId,
  ]);
  for (const id of ids) {
    const amount = merged.get(id)!;
    if (amount === 0n) continue;
    await tx.query(`INSERT INTO consumer.econ_entries(journal_id,account_id,amount) VALUES($1,$2,$3)`, [journal, id, amount.toString()]);
    await tx.query(`UPDATE consumer.econ_balances SET balance=balance+$2, version=version+1 WHERE account_id=$1`, [id, amount.toString()]);
  }
  return journal;
}

export async function balanceOf(tx: Tx, accountId: string): Promise<bigint> {
  const r = (await tx.query<{ balance: string }>(`SELECT balance::text AS balance FROM consumer.econ_balances WHERE account_id=$1`, [accountId])).rows[0];
  return BigInt(r?.balance ?? "0");
}

/** UNIQUE(actor, key) with a parameter hash: replays return the stored result; changed params conflict. */
export async function command<T>(tx: Tx, actor: Principal, key: string, params: unknown, fn: () => Promise<T>): Promise<T> {
  const hash = createHash("sha256").update(JSON.stringify(params)).digest("hex");
  const inserted = await tx.query(
    `INSERT INTO consumer.econ_commands(actor_id,idempotency_key,params_hash) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING actor_id`,
    [actor.userId, key, hash],
  );
  if (!inserted.rows.length) {
    const prior = (
      await tx.query<{ params_hash: string; result: T | null }>(
        `SELECT params_hash, result FROM consumer.econ_commands WHERE actor_id=$1 AND idempotency_key=$2 FOR UPDATE`,
        [actor.userId, key],
      )
    ).rows[0]!;
    if (prior.params_hash !== hash) fail("CONFLICT", "This request key was already used with different details.");
    if (prior.result !== null) return prior.result;
  }
  const result = await fn();
  await tx.query(`UPDATE consumer.econ_commands SET result=$3 WHERE actor_id=$1 AND idempotency_key=$2`, [actor.userId, key, JSON.stringify(result ?? null)]);
  return result;
}

/** One sandbox grant per (user, epoch, asset); rejoining or signing in again never re-grants. */
export async function grant(tx: Tx, actor: Principal, epoch: number): Promise<boolean> {
  const exists = await tx.query(`SELECT 1 FROM consumer.econ_grants WHERE user_id=$1 AND epoch=$2 AND asset=$3`, [actor.userId, epoch, ASSET]);
  if (exists.rows.length) return false;
  const journal = await post(tx, { reason: "sandbox_grant", refKind: "grant", refId: null, actorId: actor.userId }, [
    { account: await account(tx, "issuance"), amount: -GRANT },
    { account: await account(tx, "user_available", actor.userId), amount: GRANT },
  ]);
  const r = await tx.query(
    `INSERT INTO consumer.econ_grants(user_id,epoch,asset,journal_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING user_id`,
    [actor.userId, epoch, ASSET, journal],
  );
  if (!r.rows.length) fail("CONFLICT", "Grant already issued.");
  return true;
}

export const termsDigest = (terms: unknown) => createHash("sha256").update(JSON.stringify(terms)).digest("hex");

/** Independent reconciliation: every journal balances, cached balances equal entry sums, no illegal negatives. */
export async function reconcile(tx: Tx) {
  const unbalanced = (
    await tx.query<{ journal_id: string }>(`SELECT journal_id FROM consumer.econ_entries GROUP BY journal_id HAVING sum(amount) <> 0`)
  ).rows.length;
  const drift = (
    await tx.query<{ account_id: string }>(
      `SELECT b.account_id FROM consumer.econ_balances b LEFT JOIN (SELECT account_id, sum(amount) s FROM consumer.econ_entries GROUP BY account_id) e
       ON e.account_id=b.account_id WHERE b.balance <> COALESCE(e.s,0)`,
    )
  ).rows.length;
  const negative = (
    await tx.query<{ id: string }>(
      `SELECT a.id FROM consumer.econ_accounts a JOIN consumer.econ_balances b ON b.account_id=a.id WHERE b.balance < 0 AND a.kind NOT IN ('issuance','venue_clearing')`,
    )
  ).rows.length;
  const openPots = (
    await tx.query<{ id: string }>(
      `SELECT a.id FROM consumer.econ_accounts a JOIN consumer.econ_balances b ON b.account_id=a.id
       LEFT JOIN consumer.native_pools p ON p.id=a.ref_id AND a.kind='pool_pot'
       LEFT JOIN consumer.native_contests c ON c.id=a.ref_id AND a.kind IN ('contest_pot','contest_sponsor')
       WHERE b.balance <> 0 AND (p.state IN ('settled','refunded','cancelled') OR c.state IN ('settled','refunded','cancelled'))`,
    )
  ).rows.length;
  const total = (await tx.query<{ s: string | null }>(`SELECT sum(balance)::text AS s FROM consumer.econ_balances`)).rows[0]?.s ?? "0";
  return { unbalancedJournals: unbalanced, balanceDrift: drift, illegalNegatives: negative, settledPotsNotEmpty: openPots, sumOfAllBalances: total ?? "0", ok: !unbalanced && !drift && !negative && !openPots && BigInt(total ?? "0") === 0n };
}
