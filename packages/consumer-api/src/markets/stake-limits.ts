// What the program refuses on a stake (programs/sledge: StakeOutOfRange, a closed pool), checked
// before anything is reserved or signed, so a bad stake never costs a wallet prompt, a spending
// reservation or the 90-second wait for the abandoned transaction to expire.
import type { ChainPool } from "./solana/chain";
import { fail } from "./util";

const usdc = (minor: string) => {
  const n = Number(minor) / 1_000_000;
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
};

export function assertStakeAllowed(pool: Pick<ChainPool, "status" | "closeAt" | "minStake" | "maxStake">, amount: bigint, nowSeconds: number) {
  if (pool.status !== "open" || nowSeconds >= pool.closeAt) fail("CONFLICT", "This pool is closed for new stakes.", { reason: "MARKET_CLOSED" });
  if (amount < BigInt(pool.minStake) || amount > BigInt(pool.maxStake))
    fail("INVALID_INPUT", `Stakes on this pool are between ${usdc(pool.minStake)} and ${usdc(pool.maxStake)} test USDC.`, { reason: "STAKE_OUT_OF_RANGE" });
}
