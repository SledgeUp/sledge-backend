// Engineer A: what a confirmed transaction actually did, checked before any receipt is recorded.
// Never trusts the client: instructions are decoded from the transaction itself, amounts come
// from the program's events and the vault's token balances. Used by tracked operations (sync and
// the reconciler) and by the legacy receipt routes. See docs/OPERATIONS_API.md, "Effect checks".
import { BorshInstructionCoder, EventParser, type Idl, type Program } from "@anchor-lang/core";
import type { PublicKey, TokenBalance, VersionedTransactionResponse } from "@solana/web3.js";
import type { ChainAction } from "@vertigo/consumer-contracts";
import idl from "./solana/idl.json";

export type EffectExpectation = {
  action: ChainAction;
  wallet: string;
  /** The pool or contest account. */
  market: string;
  /** Parlay ticket (entry) account, for parlay.ticket and parlay.fund. */
  ticket?: string | null;
  /** The market's token vault, for actions that move collateral. */
  vault?: string | null;
  /** Collateral the wallet must have paid into the vault; null = read it from the event (legacy stake receipts). */
  amount?: bigint | null;
  /** Pool side; null = read it from the event. */
  side?: "yes" | "no" | null;
};

export type Effect =
  | { ok: true; side: "yes" | "no" | null; amount: bigint | null }
  | { ok: false; detail: string };

type AnyProgram = Pick<Program, "programId" | "coder">;
type Decoded = { name: string; accounts: Record<string, string> };

const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
const instructionCoder = new BorshInstructionCoder(idl as Idl);
const ACCOUNTS: Record<string, string[]> = Object.fromEntries(
  (idl as { instructions: { name: string; accounts: { name: string }[] }[] }).instructions.map((i) => [
    camel(i.name),
    i.accounts.map((a) => camel(a.name)),
  ]),
);

/** Top-level instructions of this program, decoded with their named accounts. */
function decodeInstructions(program: AnyProgram, tx: VersionedTransactionResponse): Decoded[] {
  const message = tx.transaction.message;
  const keys = message.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses ?? undefined });
  const out: Decoded[] = [];
  for (const ix of message.compiledInstructions) {
    if (!keys.get(ix.programIdIndex)?.equals(program.programId)) continue;
    const decoded = instructionCoder.decode(Buffer.from(ix.data));
    if (!decoded) {
      out.push({ name: "unknown", accounts: {} });
      continue;
    }
    const name = camel(decoded.name);
    const names = ACCOUNTS[name] ?? [];
    const accounts: Record<string, string> = {};
    ix.accountKeyIndexes.forEach((k, i) => {
      if (names[i]) accounts[names[i]!] = keys.get(k)!.toBase58();
    });
    out.push({ name, accounts });
  }
  return out;
}

function signers(tx: VersionedTransactionResponse): string[] {
  const message = tx.transaction.message;
  const keys = message.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses ?? undefined });
  return Array.from({ length: message.header.numRequiredSignatures }, (_, i) => keys.get(i)!.toBase58());
}

/** Net change of a token account's balance in this transaction (0 if it never appears). */
export function tokenDelta(tx: VersionedTransactionResponse, account: string): bigint {
  const keys = tx.transaction.message.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses ?? undefined });
  let index = -1;
  for (let i = 0; i < keys.length; i++) if (keys.get(i)!.toBase58() === account) index = i;
  if (index < 0) return 0n;
  const amount = (list: TokenBalance[] | null | undefined) =>
    BigInt(list?.find((b) => b.accountIndex === index)?.uiTokenAmount.amount ?? "0");
  return amount(tx.meta?.postTokenBalances) - amount(tx.meta?.preTokenBalances);
}

type StakedEvent = { pool: PublicKey; owner: PublicKey; side: object; amount: { toString(): string } };
function stakedEvents(program: AnyProgram, tx: VersionedTransactionResponse) {
  const parser = new EventParser(program.programId, program.coder);
  const out: { pool: string; owner: string; side: "yes" | "no"; amount: bigint }[] = [];
  for (const ev of parser.parseLogs(tx.meta?.logMessages ?? [])) {
    if (ev.name.toLowerCase() !== "staked") continue;
    const d = ev.data as StakedEvent;
    out.push({
      pool: d.pool.toBase58(),
      owner: d.owner.toBase58(),
      side: Object.keys(d.side)[0] === "yes" ? "yes" : "no",
      amount: BigInt(d.amount.toString()),
    });
  }
  return out;
}

const NAMES: Record<ChainAction, { ix: string; signer: string; market: string }> = {
  "pool.create": { ix: "createPool", signer: "creator", market: "pool" },
  "pool.stake": { ix: "stake", signer: "owner", market: "pool" },
  "pool.propose": { ix: "proposeOutcome", signer: "resolver", market: "pool" },
  "pool.object": { ix: "object", signer: "objector", market: "pool" },
  "parlay.create": { ix: "createContest", signer: "creator", market: "contest" },
  "parlay.ticket": { ix: "createEntry", signer: "leader", market: "contest" },
  "parlay.fund": { ix: "fundEntry", signer: "member", market: "contest" },
  "parlay.propose": { ix: "proposeResults", signer: "resolver", market: "contest" },
  "parlay.object": { ix: "objectResults", signer: "objector", market: "contest" },
};

/**
 * Checks a confirmed, successful transaction against what was prepared (or, for a legacy
 * receipt, against what the receipt claims). Failing transactions are the caller's concern.
 */
export function checkEffect(program: AnyProgram, tx: VersionedTransactionResponse, expect: EffectExpectation): Effect {
  if (tx.meta?.err) return { ok: false, detail: "The transaction failed on chain." };
  if (!signers(tx).includes(expect.wallet)) return { ok: false, detail: "Not signed by this wallet." };
  const ixs = decodeInstructions(program, tx);
  const spec = NAMES[expect.action];
  const matching = ixs.filter(
    (i) => i.name === spec.ix && i.accounts[spec.signer] === expect.wallet && i.accounts[spec.market] === expect.market,
  );
  if (matching.length !== 1) return { ok: false, detail: `Expected one ${spec.ix} for this wallet and market, found ${matching.length}.` };

  const vaultPaid = () => (expect.vault ? tokenDelta(tx, expect.vault) : null);
  const fundsFor = (ticket: string) => {
    const funds = ixs.filter((i) => i.name === "fundEntry");
    if (funds.length !== 1) return `Expected one fund_entry, found ${funds.length}.`;
    const f = funds[0]!;
    if (f.accounts.member !== expect.wallet || f.accounts.entry !== ticket || f.accounts.contest !== expect.market)
      return "fund_entry is for a different ticket or member.";
    return null;
  };

  switch (expect.action) {
    case "pool.stake": {
      if (ixs.filter((i) => i.name === "stake").length !== 1) return { ok: false, detail: "Expected exactly one stake." };
      const events = stakedEvents(program, tx).filter((e) => e.pool === expect.market && e.owner === expect.wallet);
      if (events.length !== 1) return { ok: false, detail: "No single Staked event for this wallet and pool." };
      const ev = events[0]!;
      if (expect.side && ev.side !== expect.side) return { ok: false, detail: `Staked ${ev.side}, prepared ${expect.side}.` };
      if (expect.amount != null && ev.amount !== expect.amount)
        return { ok: false, detail: `Staked ${ev.amount}, prepared ${expect.amount}.` };
      const paid = vaultPaid();
      if (paid !== null && paid !== ev.amount) return { ok: false, detail: `Vault received ${paid}, stake was ${ev.amount}.` };
      return { ok: true, side: ev.side, amount: ev.amount };
    }
    case "parlay.ticket":
    case "parlay.fund": {
      const ticket = expect.ticket;
      if (!ticket) return { ok: false, detail: "No ticket to check." };
      if (expect.action === "parlay.ticket" && matching[0]!.accounts.entry !== ticket)
        return { ok: false, detail: "create_entry is for a different ticket." };
      const fundIssue = fundsFor(ticket);
      if (fundIssue) return { ok: false, detail: fundIssue };
      const paid = vaultPaid();
      if (paid === null || expect.amount == null) return { ok: false, detail: "No amount to check." };
      if (paid !== expect.amount) return { ok: false, detail: `Funded amount ${paid}, expected ${expect.amount}.` };
      return { ok: true, side: null, amount: paid };
    }
    default:
      return { ok: true, side: null, amount: null };
  }
}
