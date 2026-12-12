// Effect checks against real Sledge instructions in synthetic confirmed transactions: the bugs from
// docs/OPERATIONS_API.md (an objection recorded as a share, a second share hidden in the same
// transaction) and the honest cases.
import { describe, expect, it } from "vitest";
import { Keypair, PublicKey, Transaction, type TransactionInstruction, type VersionedTransactionResponse } from "@solana/web3.js";
import idl from "./solana/idl.json";
import { solanaChain } from "./solana/chain";
import { checkEffect, tokenDelta } from "./effects";

const relayer = Keypair.generate();
const chain = solanaChain({
  rpcUrl: "http://127.0.0.1:1",
  cluster: "localnet",
  programId: (idl as { address: string }).address,
  mint: Keypair.generate().publicKey.toBase58(),
  relayerSecret: JSON.stringify(Array.from(relayer.secretKey)),
  appOrigin: "http://localhost",
});
const leader = Keypair.generate().publicKey;
const member = Keypair.generate().publicKey;
const contest = chain.pda.contest(leader, 7n);
const entry = chain.pda.entry(contest, leader);
const vault = chain.pda.vault(contest);
const pool = chain.pda.pool(leader, 9n);
const poolVault = chain.pda.vault(pool);

/** A confirmed transaction response around `ixs`, with the vault's balance moving by `paid`. */
function confirmed(
  ixs: TransactionInstruction[],
  signer: PublicKey,
  opts: { vault?: PublicKey; paid?: bigint; logs?: string[]; err?: unknown } = {},
): VersionedTransactionResponse {
  const tx = new Transaction({ feePayer: relayer.publicKey, recentBlockhash: "11111111111111111111111111111111" });
  tx.add(...ixs);
  // Mark the wallet as a signer even if no instruction needs it (crafted transactions).
  tx.setSigners(relayer.publicKey, signer);
  const message = tx.compileMessage();
  const keys = message.accountKeys.map((k) => k.toBase58());
  const index = opts.vault ? keys.indexOf(opts.vault.toBase58()) : -1;
  const balance = (amount: bigint) => ({
    accountIndex: index,
    mint: chain.mint.toBase58(),
    uiTokenAmount: { amount: amount.toString(), decimals: 6, uiAmount: null, uiAmountString: "" },
  });
  return {
    slot: 1,
    blockTime: null,
    transaction: { message, signatures: [] },
    meta: {
      err: opts.err ?? null,
      fee: 5000,
      preBalances: [],
      postBalances: [],
      logMessages: opts.logs ?? [],
      preTokenBalances: index >= 0 ? [balance(10_000_000n)] : [],
      postTokenBalances: index >= 0 ? [balance(10_000_000n + (opts.paid ?? 0n))] : [],
      loadedAddresses: { writable: [], readonly: [] },
    },
  } as unknown as VersionedTransactionResponse;
}

/** Program logs carrying one Staked event, Borsh-encoded the way the program emits it. */
function stakedLogs(owner: PublicKey, side: "yes" | "no", amount: bigint) {
  const event = (idl as { events: { name: string; discriminator: number[] }[] }).events.find((e) => e.name === "Staked")!;
  const u64 = (n: bigint) => {
    const b = Buffer.alloc(8);
    b.writeBigUInt64LE(n);
    return b;
  };
  const data = Buffer.concat([
    Buffer.from(event.discriminator),
    pool.toBuffer(),
    owner.toBuffer(),
    Buffer.from([SIDES.indexOf(side)]),
    u64(amount),
    u64(0n),
    u64(0n),
  ]);
  const id = chain.program.programId.toBase58();
  return [`Program ${id} invoke [1]`, `Program data: ${data.toString("base64")}`, `Program ${id} success`];
}
const SIDES = (idl as { types: { name: string; type: { variants?: { name: string }[] } }[] }).types
  .find((t) => t.name === "Side")!
  .type.variants!.map((v) => v.name.toLowerCase());

describe("effect checks", () => {
  it("records a co-owner's share only for its own fund_entry and exact amount", async () => {
    const fund = await chain.fundEntry(contest, entry, member);
    const ok = checkEffect(chain.program, confirmed([fund], member, { vault, paid: 4_000_000n }), {
      action: "parlay.fund", wallet: member.toBase58(), market: contest.toBase58(), ticket: entry.toBase58(), vault: vault.toBase58(), amount: 4_000_000n,
    });
    expect(ok).toEqual({ ok: true, side: null, amount: 4_000_000n });
    expect(tokenDelta(confirmed([fund], member, { vault, paid: 4_000_000n }), vault.toBase58())).toBe(4_000_000n);
  });

  it("rejects an objection (or any transaction that only touches the ticket) as a share", async () => {
    const objection = await chain.objectResults(contest, entry, member);
    const r = checkEffect(chain.program, confirmed([objection], member), {
      action: "parlay.fund", wallet: member.toBase58(), market: contest.toBase58(), ticket: entry.toBase58(), vault: vault.toBase58(), amount: 4_000_000n,
    });
    expect(r.ok).toBe(false);
  });

  it("rejects a share with the wrong amount, and a second share hidden in the same transaction", async () => {
    const fund = await chain.fundEntry(contest, entry, member);
    const short = checkEffect(chain.program, confirmed([fund], member, { vault, paid: 3_000_000n }), {
      action: "parlay.fund", wallet: member.toBase58(), market: contest.toBase58(), ticket: entry.toBase58(), vault: vault.toBase58(), amount: 4_000_000n,
    });
    expect(short).toEqual({ ok: false, detail: "Funded amount 3000000, expected 4000000." });
    const other = chain.pda.entry(contest, member);
    const twice = checkEffect(chain.program, confirmed([fund, await chain.fundEntry(contest, other, member)], member, { vault, paid: 8_000_000n }), {
      action: "parlay.fund", wallet: member.toBase58(), market: contest.toBase58(), ticket: entry.toBase58(), vault: vault.toBase58(), amount: 4_000_000n,
    });
    expect(twice.ok).toBe(false);
  });

  it("needs create_entry and the leader's fund_entry for a ticket", async () => {
    const create = await chain.createEntry(contest, leader, "duo", 1, [leader, member], [6_000_000n, 4_000_000n]);
    const fund = await chain.fundEntry(contest, entry, leader);
    const expectTicket = { action: "parlay.ticket" as const, wallet: leader.toBase58(), market: contest.toBase58(), ticket: entry.toBase58(), vault: vault.toBase58(), amount: 6_000_000n };
    expect(checkEffect(chain.program, confirmed([create, fund], leader, { vault, paid: 6_000_000n }), expectTicket).ok).toBe(true);
    expect(checkEffect(chain.program, confirmed([create], leader), expectTicket).ok).toBe(false);
  });

  it("takes a stake's side and amount from the Staked event and the vault", async () => {
    const stake = await chain.stake(pool, member, 0, 5_000_000n);
    const tx = confirmed([stake], member, { vault: poolVault, paid: 5_000_000n, logs: stakedLogs(member, "yes", 5_000_000n) });
    const expectation = { action: "pool.stake" as const, wallet: member.toBase58(), market: pool.toBase58(), vault: poolVault.toBase58() };
    expect(checkEffect(chain.program, tx, { ...expectation, amount: null, side: null })).toEqual({ ok: true, side: "yes", amount: 5_000_000n });
    expect(checkEffect(chain.program, tx, { ...expectation, amount: 5_000_000n, side: "no" }).ok).toBe(false);
    expect(checkEffect(chain.program, tx, { ...expectation, amount: 6_000_000n, side: "yes" }).ok).toBe(false);
  });

  it("matches create, propose and object to the exact market and signer", async () => {
    const create = await chain.createPool({
      creator: leader, resolver: leader, nonce: 9n, kind: "standard", question: "q?", groupId: new Uint8Array(16),
      closeAt: 2_000_000_000, objectionSecs: 60, resolveWindowSecs: 3600, minStake: 1n, maxStake: 2n,
    });
    expect(checkEffect(chain.program, confirmed([create], leader), { action: "pool.create", wallet: leader.toBase58(), market: pool.toBase58() }).ok).toBe(true);
    // A transaction that merely lists the pool's address (e.g. a stake by someone else) can't confirm its creation.
    const stake = await chain.stake(pool, leader, 0, 1n);
    expect(checkEffect(chain.program, confirmed([stake], leader), { action: "pool.create", wallet: leader.toBase58(), market: pool.toBase58() }).ok).toBe(false);
    const propose = await chain.propose(pool, leader, "yes");
    expect(checkEffect(chain.program, confirmed([propose], leader), { action: "pool.propose", wallet: member.toBase58(), market: pool.toBase58() }).ok).toBe(false);
    expect(checkEffect(chain.program, confirmed([propose], leader, { err: { InstructionError: [0, { Custom: 6017 }] } }), { action: "pool.propose", wallet: leader.toBase58(), market: pool.toBase58() }).ok).toBe(false);
  });
});
