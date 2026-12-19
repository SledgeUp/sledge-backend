import type { Tx } from "../db";
import type { ChainPool } from "./solana/chain";

/** How many pool accounts to read per RPC call (getMultipleAccounts allows 100). */
export const POOL_READ_BATCH = 100;

/**
 * Pools this database still owes keeper work on: not yet marked settled. Returns null when the
 * settled_at column is missing (ops_0002 not applied yet), so the caller falls back to a full scan.
 */
export async function unsettledPoolAddresses(db: Tx, network: string, programId: string): Promise<string[] | null> {
  try {
    const rows = await db.query<{ address: string }>(
      "SELECT address FROM consumer.market_pools WHERE cluster=$1 AND program_id=$2 AND settled_at IS NULL ORDER BY close_at",
      [network, programId],
    );
    return rows.rows.map((r) => r.address);
  } catch (e) {
    if (isMissingColumn(e)) return null;
    throw e;
  }
}

/** Read pool accounts in batches; a missing account (closed) comes back as null. */
export async function readPoolsBatched(
  readPools: (addresses: string[]) => Promise<(ChainPool | null)[]>,
  addresses: string[],
  size = POOL_READ_BATCH,
): Promise<{ address: string; pool: ChainPool | null }[]> {
  const out: { address: string; pool: ChainPool | null }[] = [];
  for (let i = 0; i < addresses.length; i += size) {
    const batch = addresses.slice(i, i + size);
    const pools = await readPools(batch);
    batch.forEach((address, j) => out.push({ address, pool: pools[j] ?? null }));
  }
  return out;
}

/** A pool needs no more keeper work once it is final and swept, or its account is gone. */
export const poolSettled = (pool: ChainPool | null) => pool === null || (pool.status === "final" && pool.swept);

/** Mark pools settled so later runs skip them. Ignores a missing column (migration not applied). */
export async function markPoolsSettled(db: Tx, addresses: string[]): Promise<void> {
  if (!addresses.length) return;
  try {
    await db.query("UPDATE consumer.market_pools SET settled_at=now() WHERE address = ANY($1) AND settled_at IS NULL", [addresses]);
  } catch (e) {
    if (!isMissingColumn(e)) throw e;
  }
}

function isMissingColumn(e: unknown) {
  const code = (e as { code?: string })?.code;
  return code === "42703" || (e instanceof Error && /settled_at/.test(e.message) && /does not exist/.test(e.message));
}
