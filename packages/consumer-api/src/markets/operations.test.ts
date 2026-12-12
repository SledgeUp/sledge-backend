// Tracked operations on embedded PostgreSQL with a scripted chain: every status transition, the
// database-level PREVIOUS_PENDING guard, restart recovery by the reconciler, recording retries and
// the 24-hour spending usage. Real Sledge instructions; only the RPC answers are scripted.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { Keypair, Transaction, type TransactionInstruction, type VersionedTransactionResponse } from "@solana/web3.js";
import { ConsumerError, type Principal } from "@vertigo/consumer-contracts";
import { migrate, migrationManifest } from "../migrations";
import type { Database, Tx } from "../db";
import { checkFundingAllowed } from "../account";
import idl from "./solana/idl.json";
import { solanaChain } from "./solana/chain";
import { solanaOperations, type OperationRow } from "./operations";
import { base58 } from "./util";

const pg = new PGlite();
const adapt = (p: { query: (s: string, v?: unknown[]) => Promise<{ rows: unknown[] }>; exec: (s: string) => Promise<unknown> }): Tx => ({
  async query<T extends Record<string, unknown>>(sql: string, params?: unknown[]) {
    if (migrationManifest.some((m) => m.sql === sql)) {
      await p.exec(sql);
      return { rows: [] };
    }
    return { rows: (await p.query(sql, params)).rows as T[] };
  },
});
const db: Database = { ...adapt(pg), transaction: (fn) => pg.transaction((p) => fn(adapt(p))) };

const relayer = Keypair.generate();
const real = solanaChain({
  rpcUrl: "http://127.0.0.1:1",
  cluster: "devnet",
  programId: (idl as { address: string }).address,
  mint: Keypair.generate().publicKey.toBase58(),
  relayerSecret: JSON.stringify(Array.from(relayer.secretKey)),
  appOrigin: "http://localhost",
});
const leader = Keypair.generate().publicKey;
const member = Keypair.generate().publicKey;
const contest = real.pda.contest(leader, 7n);
const entry = real.pda.entry(contest, leader);
const vault = real.pda.vault(contest);

// Scripted RPC: what the chain says about each signature right now.
type Answer =
  | { status: null }
  | { status: { err: unknown; confirmationStatus: "processed" | "confirmed" | "finalized" }; tx?: VersionedTransactionResponse | null };
let height = 100;
let answers = new Map<string, Answer>();
let rpcDown = false;
const signed = new Map<string, Transaction>();
const chain = {
  ...real,
  async prepare(ixs: TransactionInstruction[]) {
    const t = new Transaction({ feePayer: relayer.publicKey, recentBlockhash: Keypair.generate().publicKey.toBase58() }).add(...ixs);
    t.partialSign(relayer);
    const signature = base58(t.signature!);
    signed.set(signature, t);
    return { transaction: t.serialize({ requireAllSignatures: false }).toString("base64"), signature, lastValidBlockHeight: 150 };
  },
  async finalizedBlockHeight() {
    if (rpcDown) throw new Error("fetch failed");
    return height;
  },
  async signatureStatuses(sigs: string[]) {
    if (rpcDown) throw new Error("fetch failed");
    return sigs.map((s) => (answers.get(s)?.status ?? null) as never);
  },
  async getTransaction(sig: string) {
    const a = answers.get(sig);
    return a && "tx" in a ? (a.tx ?? null) : null;
  },
} as typeof real;

/** A confirmed response for a prepared transaction, with the contest vault moving by `paid`. */
function landed(signature: string, paid: bigint, signer = member, ixs?: TransactionInstruction[]): VersionedTransactionResponse {
  const base = signed.get(signature)!;
  const t = ixs ? new Transaction({ feePayer: relayer.publicKey, recentBlockhash: base.recentBlockhash }).add(...ixs) : base;
  t.setSigners(relayer.publicKey, signer);
  const message = t.compileMessage();
  const index = message.accountKeys.findIndex((k) => k.equals(vault));
  const bal = (n: bigint) => [{ accountIndex: index, mint: real.mint.toBase58(), uiTokenAmount: { amount: n.toString(), decimals: 6, uiAmount: null, uiAmountString: "" } }];
  return {
    slot: 1,
    blockTime: null,
    transaction: { message, signatures: [signature] },
    meta: { err: null, fee: 5000, preBalances: [], postBalances: [], logMessages: [], preTokenBalances: index >= 0 ? bal(0n) : [], postTokenBalances: index >= 0 ? bal(paid) : [], loadedAddresses: { writable: [], readonly: [] } },
  } as unknown as VersionedTransactionResponse;
}

const ops = solanaOperations({ chain, network: "devnet" });
let recorded: string[] = [];
let recorderFails = 0;
ops.register("parlay.fund", async (tx, op) => {
  if (recorderFails > 0) {
    recorderFails--;
    throw new Error("database hiccup");
  }
  recorded.push(op.signature!);
  const id = randomUUID();
  const inserted = (
    await tx.query<{ id: string }>(
      `INSERT INTO consumer.market_parlay_receipts(id,parlay_id,user_id,wallet,kind,entry,amount,signature) VALUES($1,$2,$3,$4,'fund',$5,$6,$7)
       ON CONFLICT(signature) DO NOTHING RETURNING id`,
      [id, op.resource_id, op.user_id, op.wallet, op.ticket, op.amount, op.signature],
    )
  ).rows[0];
  return inserted?.id ?? (await tx.query<{ id: string }>("SELECT id FROM consumer.market_parlay_receipts WHERE signature=$1", [op.signature])).rows[0]!.id;
});

const actor: Principal = { userId: randomUUID(), sessionId: "s" };
const parlayId = randomUUID();
const spec = (over: Partial<Parameters<typeof ops.prepare>[1]> = {}) => ({
  actor,
  action: "parlay.fund" as const,
  resourceKind: "parlay" as const,
  resourceId: parlayId,
  market: contest.toBase58(),
  ticket: entry.toBase58(),
  rules: "parlay:v1:abc",
  wallet: member.toBase58(),
  amount: 4_000_000n,
  reserve: 4_000_000n,
  ...over,
});
const fundIx = () => real.fundEntry(contest, entry, member);
const row = async (id: string) => (await db.query<OperationRow>("SELECT *, amount::text AS amount, last_valid_block_height::text AS last_valid_block_height FROM consumer.chain_transactions WHERE id=$1", [id])).rows[0]!;
const due = (id: string) => db.query("UPDATE consumer.chain_transactions SET check_after=now()-interval '1 second' WHERE id=$1", [id]);
const pendingError = async (p: Promise<unknown>) => {
  const e = await p.then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(ConsumerError);
  return e as ConsumerError;
};

beforeAll(async () => {
  await migrate(db);
  // Synthetic users, parlays and receipts: skip foreign keys.
  await pg.exec("SET session_replication_role = replica");
});
beforeEach(async () => {
  await db.query("DELETE FROM consumer.chain_transactions");
  await db.query("DELETE FROM consumer.market_parlay_receipts");
  await db.query("DELETE FROM consumer.account_funding_authorizations");
  answers = new Map();
  height = 100;
  rpcDown = false;
  recorded = [];
  recorderFails = 0;
});

describe("tracked operations", () => {
  it("follows a share from prepared to recorded, once", async () => {
    const { meta, transaction } = await ops.prepare(db, spec(), [await fundIx()]);
    expect(meta).toMatchObject({ action: "parlay.fund", signature: expect.any(String) });
    let op = await row(meta.operationId);
    expect(ops.view(op)).toMatchObject({ status: "prepared", nextAction: "wait", transaction, explorerUrl: null, amount: "4000000" });

    // Not on chain yet, blockhash still valid: unchanged.
    op = await ops.sync(db, op);
    expect(op.status).toBe("prepared");

    answers.set(meta.signature!, { status: { err: null, confirmationStatus: "processed" } });
    op = await ops.sync(db, op);
    expect(ops.view(op)).toMatchObject({ status: "submitted", transaction: null, explorerUrl: expect.stringContaining(meta.signature!) });

    answers.set(meta.signature!, { status: { err: null, confirmationStatus: "confirmed" }, tx: landed(meta.signature!, 4_000_000n) });
    const [a, b] = await Promise.all([ops.sync(db, op), ops.sync(db, op)]);
    const view = ops.view((await row(meta.operationId)));
    expect(view).toMatchObject({ status: "recorded", nextAction: "none", receiptId: expect.any(String), message: "You paid your 4 USDC share." });
    expect([a.status, b.status]).toContain("recorded");
    expect(recorded).toEqual([meta.signature]);
    expect((await db.query("SELECT 1 FROM consumer.market_parlay_receipts")).rows).toHaveLength(1);
    // Final statuses never move again.
    expect((await ops.sync(db, await row(meta.operationId))).status).toBe("recorded");
  });

  it("allows one waiting operation per action, even for concurrent prepares", async () => {
    const results = await Promise.allSettled([ops.prepare(db, spec(), [await fundIx()]), ops.prepare(db, spec(), [await fundIx()])]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    const winner = (results.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<Awaited<ReturnType<typeof ops.prepare>>>).value;
    expect(rejected.reason).toMatchObject({ code: "CONFLICT", reason: "PREVIOUS_PENDING" });
    expect((rejected.reason as ConsumerError).details?.pending?.operationId).toBe(winner.meta.operationId);
    // Only the winner reserved spending.
    expect((await db.query("SELECT 1 FROM consumer.account_funding_authorizations")).rows).toHaveLength(1);
    // A different member's share of the same ticket is a different action.
    const other = Keypair.generate().publicKey.toBase58();
    await ops.prepare(db, spec({ wallet: other, reserve: undefined }), [await fundIx()]);
  });

  it("expires only once the finalized height passes the last valid height, then allows a retry", async () => {
    const { meta } = await ops.prepare(db, spec(), [await fundIx()]);
    height = 150; // equal to lastValidBlockHeight: it could still land
    expect((await ops.sync(db, await row(meta.operationId))).status).toBe("prepared");
    const blocked = await pendingError(ops.prepare(db, spec(), [await fundIx()]));
    expect(blocked.reason).toBe("PREVIOUS_PENDING");
    height = 151;
    const op = await ops.sync(db, await row(meta.operationId));
    expect(ops.view(op)).toMatchObject({ status: "expired", nextAction: "prepare_again", reason: { code: "BLOCKHASH_EXPIRED" }, checkAfter: null });
    // The retry is no longer blocked, and the expired share stops counting against the limit.
    await ops.prepare(db, spec(), [await fundIx()]);
  });

  it("keeps waiting while the RPC is down, and never guesses", async () => {
    const { meta } = await ops.prepare(db, spec(), [await fundIx()]);
    height = 10_000;
    rpcDown = true;
    const op = await ops.sync(db, await row(meta.operationId));
    expect(ops.view(op)).toMatchObject({ status: "prepared", nextAction: "wait", reason: { code: "RPC_UNAVAILABLE" } });
    rpcDown = false;
    expect((await ops.sync(db, op)).status).toBe("expired");
  });

  it("reports program errors by name and checks effects before recording", async () => {
    const failed = await ops.prepare(db, spec(), [await fundIx()]);
    answers.set(failed.meta.signature!, { status: { err: { InstructionError: [1, { Custom: 6015 }] }, confirmationStatus: "confirmed" } });
    const f = ops.view(await ops.sync(db, await row(failed.meta.operationId)));
    expect(f).toMatchObject({ status: "failed", reason: { code: "PROGRAM_ERROR", detail: "EntriesClosed" }, nextAction: "prepare_again" });
    expect(f.message).toBe("Solana rejected this share because entries had closed. Nothing was taken from your wallet.");

    // Confirmed, but it only objected: the share is not recorded and an operator reviews it.
    const crafted = await ops.prepare(db, spec(), [await fundIx()]);
    const objection = await real.objectResults(contest, entry, member);
    answers.set(crafted.meta.signature!, { status: { err: null, confirmationStatus: "confirmed" }, tx: landed(crafted.meta.signature!, 0n, member, [objection]) });
    const m = ops.view(await ops.sync(db, await row(crafted.meta.operationId)));
    expect(m).toMatchObject({ status: "mismatch", nextAction: "contact_support", reason: { code: "EFFECT_MISMATCH" } });
    expect(recorded).toEqual([]);
  });

  it("recovers a confirmed share nobody synced, and retries a failed recording", async () => {
    const { meta } = await ops.prepare(db, spec(), [await fundIx()]);
    // The browser closed after the wallet sent it; the reconciler finds it.
    answers.set(meta.signature!, { status: { err: null, confirmationStatus: "finalized" }, tx: landed(meta.signature!, 4_000_000n) });
    recorderFails = 1;
    await due(meta.operationId);
    const first = await ops.reconcile(db);
    expect(first.checked).toBe(1);
    expect(ops.view(await row(meta.operationId))).toMatchObject({ status: "confirmed", nextAction: "wait" });
    await due(meta.operationId);
    await ops.reconcile(db);
    expect((await row(meta.operationId)).status).toBe("recorded");
    expect(recorded).toEqual([meta.signature]);
  });
});

describe("spending usage", () => {
  it("counts each payment once, at the prepared amount, and drops what never moved", async () => {
    await db.query("INSERT INTO consumer.users(id,auth_subject,display_name) VALUES($1,$2,'Co-owner') ON CONFLICT DO NOTHING", [actor.userId, "subject-" + actor.userId]);
    await db.query("INSERT INTO consumer.account_settings(user_id,referral_code) VALUES($1,$2) ON CONFLICT(user_id) DO NOTHING", [actor.userId, randomUUID()]);
    // Recorded 4 USDC share (its receipt must not count again).
    const paid = await ops.prepare(db, spec(), [await fundIx()]);
    answers.set(paid.meta.signature!, { status: { err: null, confirmationStatus: "confirmed" }, tx: landed(paid.meta.signature!, 4_000_000n) });
    await ops.sync(db, await row(paid.meta.operationId));
    // An expired 3 USDC share: nothing moved, nothing counts.
    const gone = await ops.prepare(db, spec({ wallet: Keypair.generate().publicKey.toBase58(), amount: 3_000_000n, reserve: 3_000_000n }), [await fundIx()]);
    height = 151;
    await ops.sync(db, await row(gone.meta.operationId));
    // A waiting 2 USDC share counts: it can still land.
    height = 100;
    await ops.prepare(db, spec({ wallet: Keypair.generate().publicKey.toBase58(), amount: 2_000_000n, reserve: 2_000_000n }), [await fundIx()]);
    // A verified receipt from before tracking, with no operation or authorization: 1 USDC.
    await db.query(
      `INSERT INTO consumer.market_parlay_receipts(id,parlay_id,user_id,wallet,kind,entry,amount,signature) VALUES($1,$2,$3,'w','fund','e',1000000,$4)`,
      [randomUUID(), parlayId, actor.userId, "legacy-" + randomUUID()],
    );
    // Usage is 4 + 2 + 1 = 7 USDC.
    await db.query("UPDATE consumer.account_settings SET daily_limit=7000000 WHERE user_id=$1", [actor.userId]);
    const over = await pendingError(checkFundingAllowed(db, actor, 1n));
    expect(over).toMatchObject({ code: "FORBIDDEN", reason: "LIMIT_EXCEEDED" });
    await db.query("UPDATE consumer.account_settings SET daily_limit=7000001 WHERE user_id=$1", [actor.userId]);
    await checkFundingAllowed(db, actor, 1n);
    await db.query("UPDATE consumer.account_settings SET daily_limit=NULL WHERE user_id=$1", [actor.userId]);
  });
});
