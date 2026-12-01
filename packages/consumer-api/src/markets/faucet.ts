// Engineer A: the test-USDC faucet guard. The relayer is the mint authority, so every route that
// tops a wallet up goes through here: a flat 50 test USDC, only when the wallet can't cover the
// stake, and at most a few grants per wallet per day.
import { randomUUID } from "node:crypto";
import type { PublicKey, TransactionInstruction } from "@solana/web3.js";
import type { Database, Tx } from "../db";
import type { SolanaChain } from "./solana/chain";
import { fail } from "./util";

export const FAUCET_AMOUNT = 50_000_000n;
export const FAUCET_GRANTS_PER_DAY = 3;
const fmt = (minor: bigint) => (Number(minor) / 1_000_000).toFixed(2);

/** Decides a top-up without touching the chain or the database (unit-tested). */
export function faucetDecision(
  balance: bigint,
  needed: bigint,
  grantsToday: number,
): { grant: boolean; error?: string; code?: "INVALID_INPUT" | "RATE_LIMIT" } {
  if (balance >= needed) return { grant: false };
  if (needed > balance + FAUCET_AMOUNT)
    return { grant: false, code: "INVALID_INPUT", error: `You have ${fmt(balance)} test USDC. Stake ${fmt(balance + FAUCET_AMOUNT)} or less.` };
  if (grantsToday >= FAUCET_GRANTS_PER_DAY)
    return { grant: false, code: "RATE_LIMIT", error: `You've had today's free test USDC (${FAUCET_GRANTS_PER_DAY} top-ups). Try a smaller stake, or come back tomorrow.` };
  return { grant: true };
}

/** Instructions to put before a stake or ticket so the wallet can pay, or a clear error. */
export async function grantTopUp(
  db: Database | Tx,
  chain: SolanaChain,
  network: string,
  owner: PublicKey,
  needed: bigint,
): Promise<TransactionInstruction[]> {
  const balance = await chain.balance(owner);
  if (balance >= needed) return [];
  const wallet = owner.toBase58();
  const recent = (
    await db.query<{ n: string }>(
      "SELECT count(*)::text AS n FROM consumer.market_faucet_grants WHERE wallet=$1 AND cluster=$2 AND created_at > now() - interval '24 hours'",
      [wallet, network],
    )
  ).rows[0];
  const decision = faucetDecision(balance, needed, Number(recent?.n ?? 0));
  if (decision.error) fail(decision.code ?? "RATE_LIMIT", decision.error);
  await db.query("INSERT INTO consumer.market_faucet_grants(id,wallet,cluster,amount) VALUES($1,$2,$3,$4)", [
    randomUUID(),
    wallet,
    network,
    FAUCET_AMOUNT.toString(),
  ]);
  return chain.faucetIxs(owner, FAUCET_AMOUNT);
}
