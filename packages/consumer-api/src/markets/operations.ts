// Engineer A: tracked chain operations (docs/OPERATIONS_API.md, section 1).
// Every user-facing prepare route records an operation keyed by a Sledge operation id. On Solana
// the relayer signs first, so the transaction id is known before the wallet signs, and the server
// can recover the receipt on its own: on sync, on GET once `checkAfter` passes, and in the keeper
// drain. Status only moves on chain evidence; an RPC outage leaves it waiting.
import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import {
  chainTxNextAction,
  ConsumerError,
  type ChainAction,
  type ChainTransaction,
  type ChainTxReason,
  type ChainTxStatus,
  type PreparedTransactionMeta,
  type Principal,
} from "@vertigo/consumer-contracts";
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import type { Database, Tx } from "../db";
import { opsReady } from "../db/ops-migrations";
import { reserveFundingIn } from "../account";
import type { SolanaChain } from "./solana/chain";
import { checkEffect, type EffectExpectation } from "./effects";
import { fail } from "./util";
import idl from "./solana/idl.json";

type Env = { Variables: { actor: Principal | null } };

export type OperationRow = {
  id: string;
  user_id: string;
  action: ChainAction;
  action_key: string;
  resource_kind: "pool" | "parlay";
  resource_id: string;
  chain: string;
  network: string;
  deployment: string;
  mint: string;
  market: string;
  ticket: string | null;
  rules: string;
  wallet: string;
  amount: string | null;
  side: "yes" | "no" | null;
  note: string | null;
  signature: string | null;
  transaction: string | null;
  last_valid_block_height: string | null;
  status: ChainTxStatus;
  reason_code: ChainTxReason | null;
  reason_detail: string | null;
  receipt_id: string | null;
  attempts: number;
  prepared_at: Date;
  expires_at: Date;
  check_after: Date | null;
  seen_at: Date | null;
  confirmed_at: Date | null;
  recorded_at: Date | null;
};

export type OperationSpec = {
  actor: Principal;
  action: ChainAction;
  resourceKind: "pool" | "parlay";
  resourceId: string;
  /** The pool or contest account. */
  market: string;
  ticket?: string | null;
  /** "pool:v1" or "parlay:v1:<legsHash>". */
  rules: string;
  wallet: string;
  /** Collateral the wallet pays in this transaction (minor units). */
  amount?: bigint | null;
  side?: "yes" | "no" | null;
  /** Objection reason, kept for the receipt. */
  note?: string | null;
  /** Reserve this amount against the account's spending limit, in the same transaction. */
  reserve?: bigint;
};

/** Stores the receipt for a confirmed, checked operation and returns its id. Idempotent. */
export type Recorder = (tx: Tx, op: OperationRow) => Promise<string>;

const WAITING: ReadonlySet<ChainTxStatus> = new Set(["prepared", "submitted", "confirmed"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Estimate shown to the client; `expired` is decided from block height, never from this. */
const EXPIRY_ESTIMATE_MS = 90_000;
const PROGRAM_ERRORS = new Map((idl as { errors: { code: number; name: string }[] }).errors.map((e) => [e.code, e.name]));

/** One waiting operation per logical action (docs/OPERATIONS_API.md, PREVIOUS_PENDING). */
export function actionKey(spec: Pick<OperationSpec, "action" | "market" | "ticket" | "wallet" | "side">): string {
  switch (spec.action) {
    case "pool.stake":
      return `${spec.action}:${spec.market}:${spec.wallet}:${spec.side}`;
    case "parlay.ticket":
      return `${spec.action}:${spec.ticket}`;
    case "parlay.fund":
      return `${spec.action}:${spec.ticket}:${spec.wallet}`;
    case "pool.object":
    case "parlay.object":
      return `${spec.action}:${spec.market}:${spec.wallet}`;
    default:
      return `${spec.action}:${spec.market}`;
  }
}

const usdc = (minor: string | null) => {
  if (!minor) return "";
  const n = Number(minor) / 1_000_000;
  return `${Number.isInteger(n) ? n : n.toFixed(2)} USDC`;
};

function noun(op: OperationRow) {
  switch (op.action) {
    case "pool.stake":
      return `${usdc(op.amount)} stake`;
    case "parlay.ticket":
      return `${usdc(op.amount)} ticket`;
    case "parlay.fund":
      return `${usdc(op.amount)} share`;
    case "pool.create":
    case "parlay.create":
      return "new market";
    case "pool.propose":
    case "parlay.propose":
      return "result";
    default:
      return "objection";
  }
}

const FAILURE_COPY: Record<string, string> = {
  EntriesClosed: " because entries had closed",
  StakeOutOfRange: " because the amount is outside this pool's limits",
  AlreadyFunded: " because this share was already paid",
  ObjectionWindowOver: " because the objection window had closed",
  WrongState: " because the market had moved on",
  Paused: " because Sledge paused new entries",
};

/** One user-safe sentence per status. */
export function operationMessage(op: OperationRow): string {
  const thing = noun(op);
  switch (op.status) {
    case "prepared":
      return "Waiting for your wallet. If you already approved it, we'll confirm it here.";
    case "submitted":
      return `Your ${thing} is on its way. This usually takes a few seconds.`;
    case "confirmed":
      return `Your ${thing} is confirmed on Solana. We're adding it to Sledge.`;
    case "recorded":
      switch (op.action) {
        case "pool.stake":
          return `You staked ${usdc(op.amount)}.`;
        case "parlay.ticket":
          return `You paid ${usdc(op.amount)} for your ticket.`;
        case "parlay.fund":
          return `You paid your ${usdc(op.amount)} share.`;
        case "pool.create":
        case "parlay.create":
          return "Your market is live.";
        case "pool.propose":
        case "parlay.propose":
          return "Your result was proposed.";
        default:
          return "Your objection was recorded.";
      }
    case "failed": {
      const why =
        op.reason_code === "INSUFFICIENT_FUNDS"
          ? " because the wallet didn't have enough test USDC"
          : (FAILURE_COPY[op.reason_detail ?? ""] ?? "");
      return `Solana rejected this ${thing.replace(/^\S+ USDC /, "")}${why}. Nothing was taken from your wallet.`;
    }
    case "expired":
      return "This transaction was never sent, so nothing was taken. You can try again.";
    case "mismatch":
      return `We couldn't match this transaction to your ${thing.replace(/^\S+ USDC /, "")}. Sledge is checking it; your funds are safe on Solana.`;
  }
}

type Observation =
  | { kind: "unchanged"; checkAfterMs: number; reason?: { code: ChainTxReason; detail: string | null } }
  | { kind: "submitted" }
  | { kind: "expired" }
  | { kind: "failed"; code: ChainTxReason; detail: string | null }
  | { kind: "confirmed" }
  | { kind: "mismatch"; detail: string };

/** Program error name (or token error) from a transaction error. */
export function failureReason(err: unknown): { code: ChainTxReason; detail: string | null } {
  const ie = (err as { InstructionError?: [number, unknown] } | null)?.InstructionError;
  const custom = ie && typeof ie[1] === "object" && ie[1] !== null ? (ie[1] as { Custom?: number }).Custom : undefined;
  if (custom === 1) return { code: "INSUFFICIENT_FUNDS", detail: null };
  if (custom !== undefined) return { code: "PROGRAM_ERROR", detail: PROGRAM_ERRORS.get(custom) ?? `Error ${custom}` };
  return { code: "PROGRAM_ERROR", detail: typeof err === "string" ? err : JSON.stringify(err).slice(0, 120) };
}

export function solanaOperations(deps: { chain: SolanaChain; network: "devnet" | "localnet" }) {
  const { chain, network } = deps;
  const recorders = new Map<ChainAction, Recorder>();

  function view(op: OperationRow): ChainTransaction {
    const waiting = WAITING.has(op.status);
    const resumable = op.status === "prepared" && op.expires_at.getTime() > Date.now();
    return {
      operationId: op.id,
      signature: op.signature,
      action: op.action,
      reference: {
        version: 1,
        chain: "solana",
        network: op.network as "devnet" | "localnet",
        deployment: op.deployment,
        kind: op.resource_kind,
        market: op.market,
        ticket: op.ticket,
        collateral: { token: op.mint, symbol: "USDC", decimals: 6 },
        rules: op.rules,
      },
      resourceId: op.resource_id,
      wallet: op.wallet,
      amount: op.amount,
      status: op.status,
      nextAction: chainTxNextAction(op.status),
      message: operationMessage(op),
      reason: op.reason_code ? { code: op.reason_code, detail: op.reason_detail } : null,
      receiptId: op.receipt_id,
      transaction: resumable ? op.transaction : null,
      explorerUrl: op.signature && op.status !== "prepared" && op.status !== "expired" ? chain.explorer("tx", op.signature) : null,
      preparedAt: op.prepared_at.toISOString(),
      expiresAt: op.expires_at.toISOString(),
      checkAfter: waiting ? (op.check_after ?? new Date()).toISOString() : null,
      confirmedAt: op.confirmed_at?.toISOString() ?? null,
      recordedAt: op.recorded_at?.toISOString() ?? null,
    };
  }

  const SELECT = `SELECT *, amount::text AS amount, last_valid_block_height::text AS last_valid_block_height FROM consumer.chain_transactions`;

  async function waitingFor(db: Tx, key: string): Promise<OperationRow | null> {
    return (
      (await db.query<OperationRow>(`${SELECT} WHERE action_key=$1 AND status IN ('prepared','submitted','confirmed')`, [key])).rows[0] ??
      null
    );
  }

  async function byId(db: Tx, id: string): Promise<OperationRow | null> {
    return (await db.query<OperationRow>(`${SELECT} WHERE id=$1`, [id])).rows[0] ?? null;
  }

  /** The operation for a Solana signature, if it was prepared through a tracked route. */
  async function bySignature(db: Tx, signature: string): Promise<OperationRow | null> {
    if (!(await opsReady(db))) return null;
    return (await db.query<OperationRow>(`${SELECT} WHERE signature=$1`, [signature])).rows[0] ?? null;
  }

  function pending(op: OperationRow): never {
    throw new ConsumerError("CONFLICT", previousPendingMessage(op), { reason: "PREVIOUS_PENDING", details: { pending: view(op) } });
  }
  function previousPendingMessage(op: OperationRow) {
    switch (op.action) {
      case "pool.stake":
        return "Your last stake on this side is still being confirmed.";
      case "parlay.ticket":
      case "parlay.fund":
        return "Your last payment for this ticket is still being confirmed.";
      default:
        return "Your last transaction for this is still being confirmed.";
    }
  }

  /**
   * Refuse to prepare a second transaction for an action that is still waiting. Checks the chain
   * first, so an operation that already expired or landed doesn't block the user.
   */
  async function assertNoPending(db: Database, spec: Pick<OperationSpec, "action" | "market" | "ticket" | "wallet" | "side">) {
    if (!(await opsReady(db))) return;
    const existing = await waitingFor(db, actionKey(spec));
    if (!existing) return;
    const now = await sync(db, existing);
    if (WAITING.has(now.status)) pending(now);
  }

  /** Signs as the relayer, records the operation (and the spending reservation) and returns both. */
  async function prepare(
    db: Database,
    spec: OperationSpec,
    ixs: TransactionInstruction[],
  ): Promise<{ transaction: string; meta: PreparedTransactionMeta }> {
    if (!(await opsReady(db))) fail("UNAVAILABLE", "Sledge is being upgraded. Try again in a minute.");
    await assertNoPending(db, spec);
    const sponsored = await chain.prepare(ixs);
    const id = randomUUID();
    const now = Date.now();
    const expiresAt = new Date(now + EXPIRY_ESTIMATE_MS);
    try {
      await db.transaction(async (tx) => {
        // Reserve first: the limit check must not count the operation being inserted.
        if (spec.reserve) await reserveFundingIn(tx, spec.actor, spec.reserve, sponsored.signature);
        await tx.query(
          `INSERT INTO consumer.chain_transactions(id,user_id,action,action_key,resource_kind,resource_id,network,deployment,mint,market,ticket,rules,
             wallet,amount,side,note,signature,transaction,last_valid_block_height,expires_at,check_after)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,now()+interval '5 seconds')`,
          [
            id, spec.actor.userId, spec.action, actionKey(spec), spec.resourceKind, spec.resourceId, network, chain.programId,
            chain.mint.toBase58(), spec.market, spec.ticket ?? null, spec.rules, spec.wallet, spec.amount?.toString() ?? null,
            spec.side ?? null, spec.note ?? null, sponsored.signature, sponsored.transaction, sponsored.lastValidBlockHeight, expiresAt,
          ],
        );
      });
    } catch (error) {
      // A concurrent prepare for the same action won the unique index.
      if ((error as { code?: string }).code === "23505") {
        const other = await waitingFor(db, actionKey(spec));
        if (other) pending(other);
      }
      throw error;
    }
    return {
      transaction: sponsored.transaction,
      meta: { operationId: id, signature: sponsored.signature, expiresAt: expiresAt.toISOString(), action: spec.action },
    };
  }

  function expectation(op: OperationRow): EffectExpectation {
    const moves = op.action === "pool.stake" || op.action === "parlay.ticket" || op.action === "parlay.fund";
    return {
      action: op.action,
      wallet: op.wallet,
      market: op.market,
      ticket: op.ticket,
      vault: moves ? chain.pda.vault(new PublicKey(op.market)).toBase58() : null,
      amount: op.amount === null ? null : BigInt(op.amount),
      side: op.side,
    };
  }

  /** Chain reads for a batch of waiting operations. Throws only if the RPC can't answer at all. */
  async function observe(ops: OperationRow[]): Promise<Map<string, Observation>> {
    const out = new Map<string, Observation>();
    const toCheck = ops.filter((o) => o.status !== "confirmed" && o.signature);
    for (const o of ops) if (o.status === "confirmed") out.set(o.id, { kind: "confirmed" });
    if (!toCheck.length) return out;
    // Height first: once the finalized height is past an operation's last valid height, every
    // block that could have included it is final, so a missing status means it never landed.
    const height = await chain.finalizedBlockHeight();
    const statuses = await chain.signatureStatuses(toCheck.map((o) => o.signature!));
    for (const [i, o] of toCheck.entries()) {
      const st = statuses[i];
      if (!st) {
        out.set(
          o.id,
          o.last_valid_block_height !== null && height > Number(o.last_valid_block_height)
            ? { kind: "expired" }
            : { kind: "unchanged", checkAfterMs: 4_000 },
        );
        continue;
      }
      if (st.err) {
        out.set(o.id, { kind: "failed", ...failureReason(st.err) });
        continue;
      }
      if (st.confirmationStatus !== "confirmed" && st.confirmationStatus !== "finalized") {
        out.set(o.id, { kind: "submitted" });
        continue;
      }
      try {
        const tx = await chain.getTransaction(o.signature!);
        if (!tx) {
          out.set(o.id, { kind: "submitted" });
          continue;
        }
        if (tx.meta?.err) {
          out.set(o.id, { kind: "failed", ...failureReason(tx.meta.err) });
          continue;
        }
        const effect = checkEffect(chain.program, tx, expectation(o));
        out.set(o.id, effect.ok ? { kind: "confirmed" } : { kind: "mismatch", detail: effect.detail });
      } catch {
        out.set(o.id, { kind: "unchanged", checkAfterMs: 15_000, reason: { code: "RPC_UNAVAILABLE", detail: null } });
      }
    }
    return out;
  }

  /** Applies an observation if the row is still in the status it was read in. */
  async function apply(db: Database, op: OperationRow, obs: Observation): Promise<OperationRow> {
    const set = (sql: string, params: unknown[] = []) =>
      db.query<OperationRow>(
        `UPDATE consumer.chain_transactions SET ${sql}, updated_at=now() WHERE id=$1 AND status=$2 RETURNING *, amount::text AS amount, last_valid_block_height::text AS last_valid_block_height`,
        [op.id, op.status, ...params],
      );
    let rows: OperationRow[];
    switch (obs.kind) {
      case "unchanged":
        rows = (
          await set(
            `check_after=now()+($3::int * interval '1 millisecond'), attempts=attempts+${obs.reason ? 1 : 0},
             reason_code=$4, reason_detail=$5`,
            [obs.checkAfterMs, obs.reason?.code ?? null, obs.reason?.detail ?? null],
          )
        ).rows;
        break;
      case "submitted":
        rows = (await set(`status='submitted', seen_at=COALESCE(seen_at,now()), check_after=now()+interval '2 seconds', reason_code=NULL, reason_detail=NULL`)).rows;
        break;
      case "expired":
        rows = (await set(`status='expired', reason_code='BLOCKHASH_EXPIRED', reason_detail=NULL, final_at=now(), check_after=NULL`)).rows;
        break;
      case "failed":
        rows = (
          await set(`status='failed', reason_code=$3, reason_detail=$4, seen_at=COALESCE(seen_at,now()), final_at=now(), check_after=NULL`, [
            obs.code,
            obs.detail,
          ])
        ).rows;
        break;
      case "mismatch":
        rows = (
          await set(
            `status='mismatch', reason_code='EFFECT_MISMATCH', reason_detail=$3, seen_at=COALESCE(seen_at,now()), confirmed_at=now(), final_at=now(), check_after=NULL`,
            [obs.detail.slice(0, 300)],
          )
        ).rows;
        break;
      case "confirmed":
        rows =
          op.status === "confirmed"
            ? [op]
            : (
                await set(
                  `status='confirmed', seen_at=COALESCE(seen_at,now()), confirmed_at=now(), reason_code=NULL, reason_detail=NULL, check_after=now()+interval '15 seconds'`,
                )
              ).rows;
        if (rows[0]) return record(db, rows[0]);
        break;
    }
    return rows[0] ?? (await byId(db, op.id)) ?? op;
  }

  /** Stores the receipt for a confirmed operation; on failure it stays confirmed and is retried. */
  async function record(db: Database, op: OperationRow): Promise<OperationRow> {
    const recorder = recorders.get(op.action);
    if (!recorder) return op;
    try {
      return await db.transaction(async (tx) => {
        const current = (await tx.query<OperationRow>(`${SELECT} WHERE id=$1 FOR UPDATE`, [op.id])).rows[0];
        if (!current || current.status !== "confirmed") return current ?? op;
        const receiptId = await recorder(tx, current);
        return (
          await tx.query<OperationRow>(
            `UPDATE consumer.chain_transactions SET status='recorded', receipt_id=$2, recorded_at=now(), final_at=now(), check_after=NULL,
               reason_code=NULL, reason_detail=NULL, updated_at=now() WHERE id=$1
             RETURNING *, amount::text AS amount, last_valid_block_height::text AS last_valid_block_height`,
            [op.id, receiptId],
          )
        ).rows[0]!;
      });
    } catch (e) {
      console.warn("Recording a confirmed operation failed", op.id, e instanceof Error ? e.message : e);
      await db.query(
        `UPDATE consumer.chain_transactions SET attempts=attempts+1, check_after=now()+interval '15 seconds', updated_at=now() WHERE id=$1 AND status='confirmed'`,
        [op.id],
      );
      return (await byId(db, op.id)) ?? op;
    }
  }

  /** Checks one operation against the chain now. Safe to call concurrently and repeatedly. */
  async function sync(db: Database, op: OperationRow): Promise<OperationRow> {
    if (!WAITING.has(op.status)) return op;
    let obs: Observation | undefined;
    try {
      obs = (await observe([op])).get(op.id);
    } catch {
      obs = { kind: "unchanged", checkAfterMs: 15_000, reason: { code: "RPC_UNAVAILABLE", detail: null } };
    }
    return obs ? apply(db, op, obs) : op;
  }

  /** Keeper drain: reconcile operations whose check is due. */
  async function reconcile(db: Database, budget = 40): Promise<{ checked: number; final: number; failed: string[] }> {
    if (!(await opsReady(db))) return { checked: 0, final: 0, failed: [] };
    const due = (
      await db.query<OperationRow>(
        `${SELECT} WHERE status IN ('prepared','submitted','confirmed') AND network=$1 AND (check_after IS NULL OR check_after<=now())
         ORDER BY check_after NULLS FIRST LIMIT $2`,
        [network, budget],
      )
    ).rows;
    if (!due.length) return { checked: 0, final: 0, failed: [] };
    let observed: Map<string, Observation>;
    try {
      observed = await observe(due);
    } catch (e) {
      for (const op of due) await apply(db, op, { kind: "unchanged", checkAfterMs: 15_000, reason: { code: "RPC_UNAVAILABLE", detail: null } });
      return { checked: due.length, final: 0, failed: [`reconcile: ${e instanceof Error ? e.message.slice(0, 100) : String(e)}`] };
    }
    let final = 0;
    const failed: string[] = [];
    for (const op of due) {
      const obs = observed.get(op.id);
      if (!obs) continue;
      try {
        const after = await apply(db, op, obs);
        if (!WAITING.has(after.status)) final++;
      } catch (e) {
        failed.push(`reconcile ${op.id}: ${e instanceof Error ? e.message.slice(0, 100) : String(e)}`);
      }
    }
    return { checked: due.length, final, failed };
  }

  function mount(app: Hono<Env>, db: Database) {
    const actorOf = (c: { get: (k: "actor") => Principal | null }) => c.get("actor") ?? fail("AUTH_REQUIRED", "Sign in to continue.");
    /** The caller's operation by operation id or (Solana) signature; 404 for anyone else. */
    async function owned(actor: Principal, ref: string) {
      if (!(await opsReady(db))) fail("NOT_FOUND", "Transaction not found.");
      const op = UUID.test(ref) ? await byId(db, ref) : await bySignature(db, ref);
      if (!op || op.user_id !== actor.userId) fail("NOT_FOUND", "Transaction not found.");
      return op!;
    }

    app.get("/transactions", async (c) => {
      const actor = actorOf(c);
      if (!(await opsReady(db))) return c.json({ ok: true, data: [] });
      const open = c.req.query("open") === "1";
      const rows = (
        await db.query<OperationRow>(
          `${SELECT} WHERE user_id=$1 AND prepared_at>now()-interval '24 hours'
           ${open ? "AND status IN ('prepared','submitted','confirmed')" : ""} ORDER BY prepared_at DESC LIMIT 50`,
          [actor.userId],
        )
      ).rows;
      return c.json({ ok: true, data: rows.map(view) });
    });

    // Reads the stored row, checking the chain first once `checkAfter` has passed.
    app.get("/transactions/:ref", async (c) => {
      const op = await owned(actorOf(c), c.req.param("ref"));
      const due = WAITING.has(op.status) && (!op.check_after || op.check_after.getTime() <= Date.now());
      return c.json({ ok: true, data: view(due ? await sync(db, op) : op) });
    });

    app.post("/transactions/:ref/sync", async (c) => {
      const op = await owned(actorOf(c), c.req.param("ref"));
      return c.json({ ok: true, data: view(await sync(db, op)) });
    });
  }

  return {
    mount,
    prepare,
    assertNoPending,
    sync,
    reconcile,
    bySignature,
    view,
    /** Register how each action's receipt is stored (pools and parlays modules). */
    register(action: ChainAction, recorder: Recorder) {
      recorders.set(action, recorder);
    },
  };
}
export type SolanaOperations = ReturnType<typeof solanaOperations>;
