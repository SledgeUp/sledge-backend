// Engineer A: Solana adapter for Sledge markets. Builds instructions for the Sledge program,
// reads pool state, and signs as the relayer (fee payer) so users never need SOL.
import { BN, Program, type Provider } from "@anchor-lang/core";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  getAccount,
  TokenAccountNotFoundError,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import idl from "./idl.json";
import type { Sledge } from "./idl-types";
import { base58 } from "../util";

/** A relayer-signed transaction ready for the wallet, with what the server needs to track it. */
export type SponsoredTransaction = {
  /** base64, relayer-signed, wallet signature missing. */
  transaction: string;
  /** The relayer's signature: the transaction id. */
  signature: string;
  /** The blockhash's last valid block height; the transaction can never land after it. */
  lastValidBlockHeight: number;
};

export type SolanaMarketsConfig = {
  rpcUrl: string;
  cluster: "devnet" | "localnet";
  programId: string;
  mint: string;
  /** JSON byte array or base64 of the relayer secret key (fee payer, test-USDC mint authority). */
  relayerSecret: string;
  /** Public origin used for share links and Blinks. */
  appOrigin: string;
  /** JSON byte array of the Sledge arbiter key (config.arbiter); settles disputed pools. */
  arbiterSecret?: string;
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
  /** Fee taken from the losing side at finalize (minor units); 0 for Sledge's fee-free pools. */
  fee: string;
  paidOut: string;
  swept: boolean;
  createdAt: number;
  finalizedAt: number;
};
export type ChainPosition = { address: string; owner: string; side: "yes" | "no"; stake: string; rentPayer: string };
export type ChainContest = {
  creator: string;
  resolver: string;
  nonce: string;
  title: string;
  legsHash: string;
  nLegs: number;
  entryFee: string;
  sponsorTotal: string;
  feeBps: number;
  minEntries: number;
  maxTeam: number;
  perfectOnly: boolean;
  createdAt: number;
  closeAt: number;
  objectionSecs: number;
  resolveBy: number;
  status: "open" | "proposed" | "disputed" | "final";
  proposedYes: number;
  proposedVoid: number;
  proposedAt: number;
  resultsYes: number;
  resultsVoid: number;
  cancelled: boolean;
  noWinner: boolean;
  finalizedAt: number;
  entriesCreated: number;
  lockedEntries: number;
  scoredEntries: number;
  maxScore: number;
  winners: number;
  entryPot: string;
  fee: string;
  feesCollected: boolean;
  sponsorRefunded: boolean;
  membersToClaim: number;
  membersClaimed: number;
  paidOut: string;
  swept: boolean;
};
export type ChainEntry = {
  address: string;
  contest: string;
  leader: string;
  label: string;
  /** u32 mask: bit i = Yes on leg i. */
  picks: number;
  members: string[];
  shares: string[];
  fundedMask: number;
  claimedMask: number;
  locked: boolean;
  lockSeq: number;
  scored: boolean;
  score: number;
};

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

const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

export function solanaChain(config: SolanaMarketsConfig) {
  const connection = new Connection(config.rpcUrl, "confirmed");
  const programId = new PublicKey(config.programId);
  const mint = new PublicKey(config.mint);
  const relayer = keypair(config.relayerSecret);
  const arbiter = config.arbiterSecret ? keypair(config.arbiterSecret) : null;
  const program = new Program<Sledge>({ ...(idl as Sledge), address: programId.toBase58() } as Sledge, { connection } as Provider);
  const pda = {
    config: () => PublicKey.findProgramAddressSync([enc("config")], programId)[0],
    pool: (creator: PublicKey, nonce: bigint) =>
      PublicKey.findProgramAddressSync([enc("pool"), creator.toBuffer(), u64(nonce)], programId)[0],
    vault: (owner: PublicKey) => PublicKey.findProgramAddressSync([enc("vault"), owner.toBuffer()], programId)[0],
    position: (pool: PublicKey, owner: PublicKey, side: 0 | 1) =>
      PublicKey.findProgramAddressSync([enc("position"), pool.toBuffer(), owner.toBuffer(), Buffer.from([side])], programId)[0],
    contest: (creator: PublicKey, nonce: bigint) =>
      PublicKey.findProgramAddressSync([enc("contest"), creator.toBuffer(), u64(nonce)], programId)[0],
    entry: (contest: PublicKey, leader: PublicKey) =>
      PublicKey.findProgramAddressSync([enc("entry"), contest.toBuffer(), leader.toBuffer()], programId)[0],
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
    fee: p.fee.toString(),
    paidOut: p.paidOut.toString(),
    swept: p.swept,
    createdAt: p.createdAt.toNumber(),
    finalizedAt: p.finalizedAt.toNumber(),
  });

  const toContest = (c: any): ChainContest => ({
    creator: c.creator.toBase58(),
    resolver: c.resolver.toBase58(),
    nonce: c.nonce.toString(),
    title: c.title,
    legsHash: Buffer.from(c.legsHash).toString("hex"),
    nLegs: c.nQuestions,
    entryFee: c.entryFee.toString(),
    sponsorTotal: c.sponsorTotal.toString(),
    feeBps: c.feeBps,
    minEntries: c.minEntries,
    maxTeam: c.maxTeam,
    perfectOnly: c.perfectOnly,
    createdAt: c.createdAt.toNumber(),
    closeAt: c.closeAt.toNumber(),
    objectionSecs: c.objectionSecs,
    resolveBy: c.resolveBy.toNumber(),
    status: variant(c.status),
    proposedYes: c.proposedYes,
    proposedVoid: c.proposedVoid,
    proposedAt: c.proposedAt.toNumber(),
    resultsYes: c.resultsYes,
    resultsVoid: c.resultsVoid,
    cancelled: c.cancelled,
    noWinner: c.noWinner,
    finalizedAt: c.finalizedAt.toNumber(),
    entriesCreated: c.entriesCreated,
    lockedEntries: c.lockedEntries,
    scoredEntries: c.scoredEntries,
    maxScore: c.maxScore,
    winners: c.winners,
    entryPot: c.entryPot.toString(),
    fee: c.fee.toString(),
    feesCollected: c.feesCollected,
    sponsorRefunded: c.sponsorRefunded,
    membersToClaim: c.membersToClaim,
    membersClaimed: c.membersClaimed,
    paidOut: c.paidOut.toString(),
    swept: c.swept,
  });
  const toEntry = (address: string, e: any): ChainEntry => ({
    address,
    contest: e.contest.toBase58(),
    leader: e.leader.toBase58(),
    label: e.label,
    picks: e.answersYes,
    members: e.members.slice(0, e.nMembers).map((m: PublicKey) => m.toBase58()),
    shares: e.shares.slice(0, e.nMembers).map((x: { toString(): string }) => x.toString()),
    fundedMask: e.fundedMask,
    claimedMask: e.claimedMask,
    locked: e.locked,
    lockSeq: e.lockSeq,
    scored: e.scored,
    score: e.score,
  });
  const contestFunds = (contest: PublicKey, creator: PublicKey, treasury: PublicKey) => ({
    payer: relayer.publicKey,
    config: pda.config(),
    contest,
    vault: pda.vault(contest),
    creator,
    creatorToken: ata(creator),
    treasury,
    treasuryToken: ata(treasury),
    mint,
    tokenProgram: TOKEN_PROGRAM_ID,
    associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    systemProgram: SystemProgram.programId,
  });

  return {
    connection,
    program,
    relayer: relayer.publicKey,
    arbiter: arbiter?.publicKey ?? null,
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
    async positionsForWallet(owner: string): Promise<(ChainPosition & { pool: string })[]> {
      const rows = await program.account.position.all([{ memcmp: { offset: 40, bytes: owner } }]);
      return rows.map(({ publicKey, account }) => ({
        address: publicKey.toBase58(), pool: account.pool.toBase58(), owner: account.owner.toBase58(),
        side: variant(account.side) === ("yes" as never) ? "yes" : "no",
        stake: account.stake.toString(), rentPayer: account.rentPayer.toBase58(),
      }));
    },
    async readEntryAccounts(addresses: string[]): Promise<(ChainEntry | null)[]> {
      if (!addresses.length) return [];
      const rows = await program.account.entry.fetchMultiple(addresses.map(a => new PublicKey(a)));
      return rows.map((r,i) => r ? toEntry(addresses[i]!,r) : null);
    },
    tokenAccount(owner: string) { return ata(new PublicKey(owner)); },
    async walletBalance(owner: string): Promise<bigint> {
      try { return (await getAccount(connection, ata(new PublicKey(owner)))).amount; }
      catch(e) { if (e instanceof TokenAccountNotFoundError) return 0n; throw e; }
    },
    async allPools(): Promise<{ address: string; pool: ChainPool }[]> {
      const rows = await program.account.pool.all();
      return rows.map((r) => ({ address: r.publicKey.toBase58(), pool: toPool(r.account) }));
    },
    async readContests(addresses: string[]): Promise<(ChainContest | null)[]> {
      if (!addresses.length) return [];
      const rows = await program.account.contest.fetchMultiple(addresses.map((a) => new PublicKey(a)));
      return rows.map((r) => (r ? toContest(r) : null));
    },
    async allContests(): Promise<{ address: string; contest: ChainContest }[]> {
      const rows = await program.account.contest.all();
      return rows.map((r) => ({ address: r.publicKey.toBase58(), contest: toContest(r.account) }));
    },
    async readEntries(contest: string): Promise<ChainEntry[]> {
      const rows = await program.account.entry.all([{ memcmp: { offset: 8, bytes: contest } }]);
      return rows.map((r) => toEntry(r.publicKey.toBase58(), r.account));
    },
    async readEntry(address: string): Promise<ChainEntry | null> {
      const r = await program.account.entry.fetchNullable(new PublicKey(address));
      return r ? toEntry(address, r) : null;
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
      /** On-chain commitment to the resolution rule (first 8 bytes of its SHA-256); 0 = none. */
      matchId?: bigint;
    }) {
      const pool = pda.pool(input.creator, input.nonce);
      return program.methods
        .createPool({
          nonce: new BN(input.nonce.toString()),
          kind: { [input.kind]: {} } as never,
          question: input.question,
          groupId: Array.from(input.groupId),
          matchId: new BN((input.matchId ?? 0n).toString()),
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
    /** Arbiter decision on a pool (Disputed, or Open after close). Signed by the arbiter key. */
    arbitrate(pool: PublicKey, outcome: ChainOutcome) {
      if (!arbiter) throw new Error("The Sledge arbiter key is not configured.");
      return program.methods.arbitrate({ [outcome]: {} } as never).accountsStrict({ arbiter: arbiter.publicKey, config: pda.config(), pool }).instruction();
    },
    /** Arbiter decision on a parlay: per-leg YES and VOID bitmasks. */
    arbitrateContest(contest: PublicKey, yes: number, voidMask: number) {
      if (!arbiter) throw new Error("The Sledge arbiter key is not configured.");
      return program.methods.arbitrateContest(yes, voidMask).accountsStrict({ arbiter: arbiter.publicKey, config: pda.config(), contest }).instruction();
    },
    /** SPL Memo: commits text (e.g. an evidence hash) to the transaction, signed by the relayer. */
    memo(text: string) {
      return new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [{ pubkey: relayer.publicKey, isSigner: true, isWritable: false }], data: Buffer.from(text, "utf8") });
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

    // ------------------------------------------------- parlays (contests)
    createContest(input: {
      creator: PublicKey;
      resolver: PublicKey;
      nonce: bigint;
      title: string;
      legsHash: Uint8Array;
      nLegs: number;
      groupId: Uint8Array;
      entryFee: bigint;
      perfectOnly: boolean;
      maxTeam: number;
      minEntries: number;
      closeAt: number;
      objectionSecs: number;
      resolveWindowSecs: number;
    }) {
      const contest = pda.contest(input.creator, input.nonce);
      return program.methods
        .createContest({
          nonce: new BN(input.nonce.toString()),
          title: input.title,
          legsHash: Array.from(input.legsHash),
          nQuestions: input.nLegs,
          groupId: Array.from(input.groupId),
          entryFee: new BN(input.entryFee.toString()),
          feeBps: 0,
          creatorShareBps: 0,
          minEntries: input.minEntries,
          maxTeam: input.maxTeam,
          perfectOnly: input.perfectOnly,
          closeAt: new BN(input.closeAt),
          objectionSecs: input.objectionSecs,
          resolveWindowSecs: input.resolveWindowSecs,
          resolver: input.resolver,
        })
        .accountsStrict({
          payer: relayer.publicKey,
          creator: input.creator,
          config: pda.config(),
          contest,
          vault: pda.vault(contest),
          mint,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .instruction();
    },
    createEntry(contest: PublicKey, leader: PublicKey, label: string, picks: number, members: PublicKey[], shares: bigint[]) {
      return program.methods
        .createEntry(label, picks, members, shares.map((x) => new BN(x.toString())))
        .accountsStrict({
          payer: relayer.publicKey,
          leader,
          contest,
          entry: pda.entry(contest, leader),
          systemProgram: SystemProgram.programId,
        })
        .instruction();
    },
    fundEntry(contest: PublicKey, entry: PublicKey, member: PublicKey) {
      return program.methods
        .fundEntry()
        .accountsStrict({
          member,
          config: pda.config(),
          contest,
          entry,
          memberToken: ata(member),
          vault: pda.vault(contest),
          mint,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .instruction();
    },
    proposeResults(contest: PublicKey, resolver: PublicKey, yes: number, voided: number) {
      return program.methods.proposeResults(yes, voided).accountsStrict({ resolver, contest }).instruction();
    },
    objectResults(contest: PublicKey, entry: PublicKey, objector: PublicKey) {
      return program.methods.objectResults().accountsStrict({ objector, contest, entry }).instruction();
    },
    finalizeContest(contest: PublicKey) {
      return program.methods.finalizeContest().accountsStrict({ contest }).instruction();
    },
    scoreEntry(contest: PublicKey, entry: PublicKey) {
      return program.methods.scoreEntry().accountsStrict({ contest, entry }).instruction();
    },
    claimMember(contest: PublicKey, entry: PublicKey, member: PublicKey) {
      return program.methods
        .claimMember()
        .accountsStrict({
          payer: relayer.publicKey,
          member,
          config: pda.config(),
          contest,
          entry,
          memberToken: ata(member),
          vault: pda.vault(contest),
          mint,
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .instruction();
    },
    collectContestFees(contest: PublicKey, creator: PublicKey, treasury: PublicKey) {
      return program.methods.collectContestFees().accountsStrict(contestFunds(contest, creator, treasury)).instruction();
    },
    sweepContest(contest: PublicKey, creator: PublicKey, treasury: PublicKey) {
      return program.methods.sweepContest().accountsStrict(contestFunds(contest, creator, treasury)).instruction();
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
    /** Token account (idempotent) plus a mint of `amount` test USDC. The relayer is the mint authority. */
    faucetIxs(owner: PublicKey, amount: bigint): TransactionInstruction[] {
      return [
        createAssociatedTokenAccountIdempotentInstruction(relayer.publicKey, ata(owner), owner, mint),
        createMintToInstruction(mint, ata(owner), relayer.publicKey, amount),
      ];
    },
    /** The relayer's SOL balance in lamports (it pays every fee and rent). */
    async relayerLamports(): Promise<number> {
      return connection.getBalance(relayer.publicKey, "confirmed");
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
      return (await this.prepare(ixs)).transaction;
    },
    /** `sponsored`, plus the transaction id and blockhash expiry, so the server can track it. */
    async prepare(ixs: TransactionInstruction[]): Promise<SponsoredTransaction> {
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
      const tx = new Transaction({ feePayer: relayer.publicKey, blockhash, lastValidBlockHeight });
      tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }), ...ixs);
      tx.partialSign(relayer);
      const signature = tx.signature;
      if (!signature) throw new Error("Missing relayer signature");
      return {
        transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"),
        signature: base58(signature),
        lastValidBlockHeight,
      };
    },
    /** Finalized block height: once past a blockhash's last valid height, no fork can land it. */
    async finalizedBlockHeight(): Promise<number> {
      return connection.getBlockHeight("finalized");
    },
    /** Statuses for up to 256 signatures, searching history (null = the chain has no record). */
    async signatureStatuses(signatures: string[]) {
      return (await connection.getSignatureStatuses(signatures, { searchTransactionHistory: true })).value;
    },
    /** Recent successful signatures that touched an account, newest first. */
    async signaturesFor(address: string, limit = 20): Promise<string[]> {
      const rows = await connection.getSignaturesForAddress(new PublicKey(address), { limit }, "confirmed");
      return rows.filter((r) => !r.err).map((r) => r.signature);
    },
    async readPosition(address: string): Promise<ChainPosition | null> {
      const a = await program.account.position.fetchNullable(new PublicKey(address));
      return a
        ? { address, owner: a.owner.toBase58(), side: variant(a.side) === ("yes" as never) ? "yes" : "no", stake: a.stake.toString(), rentPayer: a.rentPayer.toBase58() }
        : null;
    },
    async getTransaction(signature: string) {
      return connection.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    },
    /** Relayer-paid transactions (cranks, resolver proposals); `asArbiter` adds the arbiter's signature. */
    async send(ixs: TransactionInstruction[], opts: { asArbiter?: boolean } = {}): Promise<string> {
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
      const tx = new Transaction({ feePayer: relayer.publicKey, blockhash, lastValidBlockHeight });
      tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }), ...ixs);
      if (opts.asArbiter && !arbiter) throw new Error("The Sledge arbiter key is not configured.");
      tx.sign(...(opts.asArbiter && arbiter ? [relayer, arbiter] : [relayer]));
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
