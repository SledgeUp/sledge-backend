// Engineer A: Solana adapter for Sledge markets. Builds instructions for the Sledge program,
// reads pool state, and signs as the relayer (fee payer) so users never need SOL.
import { BN, Program, type Provider } from "@anchor-lang/core";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import idl from "./idl.json";
import type { Sledge } from "./idl-types";

export type SolanaMarketsConfig = {
  rpcUrl: string;
  cluster: "devnet" | "localnet";
  programId: string;
  mint: string;
  /** JSON byte array or base64 of the relayer secret key (fee payer, test-USDC mint authority). */
  relayerSecret: string;
  /** Public origin used for share links and Blinks. */
  appOrigin: string;
};

export type ChainOutcome = "yes" | "no" | "void";
export type ChainPool = {
  creator: string;
  resolver: string;
  question: string;
  closeAt: number;
  objectionSecs: number;
  resolveBy: number;
  feeBps: number;
  minStake: string;
  maxStake: string;
  yesTotal: string;
  noTotal: string;
  yesPeople: number;
  noPeople: number;
  status: "open" | "proposed" | "disputed" | "final";
  proposed: "pending" | ChainOutcome;
  proposedAt: number;
  outcome: "pending" | ChainOutcome;
  settlement: "pending" | "settled" | "refundVoid" | "refundOneSided" | "refundMinimumNotMet";
  feesCollected: boolean;
  paidOut: string;
  swept: boolean;
  createdAt: number;
};
export type ChainPosition = { address: string; owner: string; side: "yes" | "no"; stake: string; rentPayer: string };

const enc = (s: string) => Buffer.from(s);
const u64 = (n: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(n);
  return b;
};
const variant = (v: object) => Object.keys(v)[0] as never;

function keypair(secret: string): Keypair {
  const raw = secret.trim();
  return Keypair.fromSecretKey(raw.startsWith("[") ? Uint8Array.from(JSON.parse(raw)) : Buffer.from(raw, "base64"));
}

export function solanaChain(config: SolanaMarketsConfig) {
  const connection = new Connection(config.rpcUrl, "confirmed");
  const programId = new PublicKey(config.programId);
  const mint = new PublicKey(config.mint);
  const relayer = keypair(config.relayerSecret);
  const program = new Program<Sledge>({ ...(idl as Sledge), address: programId.toBase58() } as Sledge, { connection } as Provider);
  const pda = {
    config: () => PublicKey.findProgramAddressSync([enc("config")], programId)[0],
    pool: (creator: PublicKey, nonce: bigint) =>
      PublicKey.findProgramAddressSync([enc("pool"), creator.toBuffer(), u64(nonce)], programId)[0],
    vault: (owner: PublicKey) => PublicKey.findProgramAddressSync([enc("vault"), owner.toBuffer()], programId)[0],
    position: (pool: PublicKey, owner: PublicKey, side: 0 | 1) =>
      PublicKey.findProgramAddressSync([enc("position"), pool.toBuffer(), owner.toBuffer(), Buffer.from([side])], programId)[0],
  };
  const ata = (owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);
  const explorer = (kind: "tx" | "address", value: string) =>
    `https://explorer.solana.com/${kind}/${value}?cluster=${config.cluster === "localnet" ? "custom&customUrl=" + encodeURIComponent(config.rpcUrl) : config.cluster}`;

  const toPool = (p: any): ChainPool => ({
    creator: p.creator.toBase58(),
    resolver: p.resolver.toBase58(),
    question: p.question,
    closeAt: p.closeAt.toNumber(),
    objectionSecs: p.objectionSecs,
    resolveBy: p.resolveBy.toNumber(),
    feeBps: p.feeBps,
    minStake: p.minStake.toString(),
    maxStake: p.maxStake.toString(),
    yesTotal: p.yesTotal.toString(),
    noTotal: p.noTotal.toString(),
    yesPeople: p.yesPeople,
    noPeople: p.noPeople,
    status: variant(p.status),
    proposed: variant(p.proposed),
    proposedAt: p.proposedAt.toNumber(),
    outcome: variant(p.outcome),
    settlement: variant(p.settlement),
    feesCollected: p.feesCollected,
    paidOut: p.paidOut.toString(),
    swept: p.swept,
    createdAt: p.createdAt.toNumber(),
  });

  return {
    connection,
    program,
    relayer: relayer.publicKey,
    mint,
    pda,
    explorer,
    cluster: config.cluster,
    programId: programId.toBase58(),
    appOrigin: config.appOrigin,

    async readPools(addresses: string[]): Promise<(ChainPool | null)[]> {
      if (!addresses.length) return [];
      const rows = await program.account.pool.fetchMultiple(addresses.map((a) => new PublicKey(a)));
      return rows.map((r) => (r ? toPool(r) : null));
    },
    async readPositions(pool: string): Promise<ChainPosition[]> {
      const rows = await program.account.position.all([{ memcmp: { offset: 8, bytes: pool } }]);
      return rows.map(({ publicKey, account }) => ({
        address: publicKey.toBase58(),
        owner: account.owner.toBase58(),
        side: variant(account.side) === ("yes" as never) ? "yes" : "no",
        stake: account.stake.toString(),
        rentPayer: account.rentPayer.toBase58(),
      }));
    },
    async allPools(): Promise<{ address: string; pool: ChainPool }[]> {
      const rows = await program.account.pool.all();
      return rows.map((r) => ({ address: r.publicKey.toBase58(), pool: toPool(r.account) }));
    },
    async treasury(): Promise<PublicKey> {
      return (await program.account.config.fetch(pda.config())).treasury;
    },

    // ------------------------------------------------------------- builders
    createPool(input: {
      creator: PublicKey;
      resolver: PublicKey;
      nonce: bigint;
      kind: "standard" | "live";
      question: string;
      groupId: Uint8Array;
      closeAt: number;
      objectionSecs: number;
      resolveWindowSecs: number;
      minStake: bigint;
      maxStake: bigint;
    }) {
      const pool = pda.pool(input.creator, input.nonce);
      return program.methods
        .createPool({
          nonce: new BN(input.nonce.toString()),
          kind: { [input.kind]: {} } as never,
          question: input.question,
          groupId: Array.from(input.groupId),
          matchId: new BN(0),
          closeAt: new BN(input.closeAt),
          objectionSecs: input.objectionSecs,
          resolveWindowSecs: input.resolveWindowSecs,
          feeBps: 0,
          creatorShareBps: 0,
          minStake: new BN(input.minStake.toString()),
          maxStake: new BN(input.maxStake.toString()),
          minPeoplePerSide: 1,
          resolver: input.resolver,
        })
        .accountsStrict({
          payer: relayer.publicKey,
          creator: input.creator,
          config: pda.config(),
          pool,
          vault: pda.vault(pool),
          mint,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .instruction();
    },
    stake(pool: PublicKey, owner: PublicKey, side: 0 | 1, amount: bigint) {
      return program.methods
        .stake(side, new BN(amount.toString()))
        .accountsStrict({
          payer: relayer.publicKey,
          owner,
          config: pda.config(),
          pool,
          position: pda.position(pool, owner, side),
          ownerToken: ata(owner),
          vault: pda.vault(pool),
          mint,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .instruction();
    },
    propose(pool: PublicKey, resolver: PublicKey, outcome: ChainOutcome) {
      return program.methods.proposeOutcome({ [outcome]: {} } as never).accountsStrict({ resolver, pool }).instruction();
    },
    object(pool: PublicKey, objector: PublicKey, side: 0 | 1) {
      return program.methods
        .object()
        .accountsStrict({ objector, pool, position: pda.position(pool, objector, side) })
        .instruction();
    },
    finalize(pool: PublicKey) {
      return program.methods.finalize().accountsStrict({ pool }).instruction();
    },
    claim(pool: PublicKey, owner: PublicKey, side: 0 | 1, rentReceiver: PublicKey) {
      return program.methods
        .claim()
        .accountsStrict({
          payer: relayer.publicKey,
          owner,
          config: pda.config(),
          pool,
          position: pda.position(pool, owner, side),
          rentReceiver,
          ownerToken: ata(owner),
          vault: pda.vault(pool),
          mint,
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .instruction();
    },
    sweep(pool: PublicKey, treasury: PublicKey) {
      return program.methods
        .sweep()
        .accountsStrict({
          payer: relayer.publicKey,
          config: pda.config(),
          pool,
          vault: pda.vault(pool),
          treasury,
          treasuryToken: ata(treasury),
          mint,
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .instruction();
    },

    /** First-time wallets get their token account and 50 test USDC in the same transaction (devnet only). */
    async faucetTopUp(owner: PublicKey, needed: bigint): Promise<TransactionInstruction[]> {
      let balance = 0n;
      try {
        balance = (await getAccount(connection, ata(owner))).amount;
      } catch {
        balance = 0n;
      }
      if (balance >= needed) return [];
      const amount = needed > 50_000_000n ? needed : 50_000_000n;
      return [
        createAssociatedTokenAccountIdempotentInstruction(relayer.publicKey, ata(owner), owner, mint),
        createMintToInstruction(mint, ata(owner), relayer.publicKey, amount),
      ];
    },
    async balance(owner: PublicKey): Promise<bigint> {
      try {
        return (await getAccount(connection, ata(owner))).amount;
      } catch {
        return 0n;
      }
    },
    /** Relayer signs first as fee payer; the wallet signs and submits. */
    async sponsored(ixs: TransactionInstruction[]): Promise<string> {
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
      const tx = new Transaction({ feePayer: relayer.publicKey, blockhash, lastValidBlockHeight });
      tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }), ...ixs);
      tx.partialSign(relayer);
      return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
    },
    /** Relayer-only transactions (permissionless cranks). */
    async send(ixs: TransactionInstruction[]): Promise<string> {
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
      const tx = new Transaction({ feePayer: relayer.publicKey, blockhash, lastValidBlockHeight });
      tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }), ...ixs);
      tx.sign(relayer);
      const sig = await connection.sendRawTransaction(tx.serialize());
      await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
      return sig;
    },
    /** True if `signature` is a confirmed, successful transaction signed by `signer` touching `account`. */
    async verifyTx(signature: string, signer: string, account: string): Promise<boolean> {
      const tx = await connection.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
      if (!tx || tx.meta?.err) return false;
      const keys = tx.transaction.message.getAccountKeys().staticAccountKeys.map((k) => k.toBase58());
      const signers = keys.slice(0, tx.transaction.message.header.numRequiredSignatures);
      return signers.includes(signer) && keys.includes(account);
    },
  };
}
export type SolanaChain = ReturnType<typeof solanaChain>;
