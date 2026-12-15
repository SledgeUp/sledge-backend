// Engineer A ↔ Engineer B: shared response shapes for transaction recovery, payouts, the host
// queue, keeper health and settlement records. v1, agreed 12 Dec 2026. Every change lands here
// and in operations-fixtures.ts together, and is announced to the other side. See
// docs/OPERATIONS_API.md.
import type { ApiErrorCode } from "./index";

// ---------------------------------------------------------------------------------------------
// Settlement reference: which exact on-chain terms a position settles under. A position keeps
// the reference it was issued with, even after a new deployment or rules version.

export type ChainId = "solana" | "base";
export type ChainNetwork = "devnet" | "localnet" | "base-sepolia";

export type SettlementReference = {
  version: 1;
  chain: ChainId;
  network: ChainNetwork;
  /** Solana program id, or the EVM contract address. */
  deployment: string;
  kind: "pool" | "parlay";
  /** The pool or contest account. */
  market: string;
  /** The parlay entry (ticket) account; null for pools. */
  ticket: string | null;
  collateral: { token: string; symbol: string; decimals: number };
  /** "pool:v1", or "parlay:v1:<legsHash>" so a ticket stays tied to the legs it bought. */
  rules: string;
};

// ---------------------------------------------------------------------------------------------
// Transactions. Every prepared transaction is an operation with a Sledge `operationId` (UUID),
// the key on every chain. On Solana the relayer signs first, as fee payer, so the chain
// signature is also known before the wallet signs and the server can recover the receipt
// without the browser. A Base adapter learns its transaction hash only after the wallet
// submits, so `signature` is nullable in the shared types.

export const chainActions = [
  "pool.create",
  "pool.stake",
  "pool.propose",
  "pool.object",
  "parlay.create",
  "parlay.ticket",
  "parlay.fund",
  "parlay.propose",
  "parlay.object",
] as const;
export type ChainAction = (typeof chainActions)[number];

/**
 * prepared   signed by the relayer, not seen on chain yet
 * submitted  seen on chain but not confirmed yet
 * confirmed  confirmed and checked; the receipt is not recorded yet (retrying)
 * recorded   confirmed, checked and the receipt is stored (final)
 * failed     landed but the program rejected it; no collateral moved (final)
 * expired    can never land: the finalized block height passed the blockhash's last valid
 *            height and the chain has no record of the signature (final)
 * mismatch   confirmed, but the chain effect is not what was prepared; an operator reviews (final)
 *
 * The server is the only authority on status. It never guesses from the clock: while the RPC
 * can't answer, a transaction stays in its current waiting status with reason RPC_UNAVAILABLE.
 */
export const chainTxStatuses = ["prepared", "submitted", "confirmed", "recorded", "failed", "expired", "mismatch"] as const;
export type ChainTxStatus = (typeof chainTxStatuses)[number];

/**
 * wait             not final; check again after `checkAfter`. Never offer a new transaction for the
 *                  same action while one is waiting, or the user could pay twice.
 * none             done; refresh the pool or ticket
 * prepare_again    nothing moved; the user can start the action again
 * contact_support  an operator is reviewing it
 */
export type ChainTxNextAction = "wait" | "none" | "prepare_again" | "contact_support";

export function chainTxNextAction(status: ChainTxStatus): ChainTxNextAction {
  switch (status) {
    case "prepared":
    case "submitted":
    case "confirmed":
      return "wait";
    case "recorded":
      return "none";
    case "failed":
    case "expired":
      return "prepare_again";
    case "mismatch":
      return "contact_support";
  }
}

export type ChainTxReason =
  /** The blockhash expired before the transaction landed. */
  | "BLOCKHASH_EXPIRED"
  /** The program rejected it; `detail` carries the program error name, e.g. "ContestClosed". */
  | "PROGRAM_ERROR"
  /** The wallet did not hold enough test USDC when it landed. */
  | "INSUFFICIENT_FUNDS"
  /** Confirmed, but the signer, account, token or amount differs from what was prepared. */
  | "EFFECT_MISMATCH"
  /** The RPC could not answer; the status is unchanged and the check is retried. */
  | "RPC_UNAVAILABLE";

export type ChainTransaction = {
  /** Sledge operation id (UUID); the key for /transactions/:operationId on every chain. */
  operationId: string;
  /** The chain transaction id. Solana: set when prepared. Base: null until the wallet submits. */
  signature: string | null;
  action: ChainAction;
  reference: SettlementReference;
  /** The Sledge pool or parlay id. */
  resourceId: string;
  /** The wallet that must sign. A position belongs to this wallet and network for good. */
  wallet: string;
  /** Collateral (minor units) this wallet pays in this transaction; null when none moves. */
  amount: string | null;
  status: ChainTxStatus;
  nextAction: ChainTxNextAction;
  /** One user-safe sentence for the current status. */
  message: string;
  reason: { code: ChainTxReason; detail: string | null } | null;
  /** The recorded receipt, once `status` is "recorded". */
  receiptId: string | null;
  /**
   * Only while `prepared` and before `expiresAt`, and only to the wallet's owner: the same
   * relayer-signed transaction (base64), so a closed wallet popup can be reopened. Signing it
   * again can't pay twice: it is the same transaction with the same id. Null otherwise.
   */
  transaction: string | null;
  /** Set once the signature is seen on chain. */
  explorerUrl: string | null;
  preparedAt: string;
  /**
   * Estimated time the transaction stops being able to land (Solana: about 60–90 s after
   * preparing). For display and polling only; `expired` is set from chain state, not this time.
   */
  expiresAt: string;
  /** When a "wait" status is worth checking again. Null for final statuses. */
  checkAfter: string | null;
  confirmedAt: string | null;
  recordedAt: string | null;
};

/** Added to every prepare response (MarketPrepared, MarketParlayPrepared) alongside `transaction`. */
export type PreparedTransactionMeta = {
  operationId: string;
  /** Solana: always set. Base: null (the hash is known only after the wallet submits). */
  signature: string | null;
  expiresAt: string;
  action: ChainAction;
};

// ---------------------------------------------------------------------------------------------
// Host queue: what each of a host's events needs next. Owners and hosts of the group only.

export const hostQueueStates = ["needs_result", "objection_window", "disputed", "awaiting_payout", "complete"] as const;
export type HostQueueState = (typeof hostQueueStates)[number];

export type HostQueueDelayReason =
  /** Auto-resolved: the official result is not published yet. */
  | "waiting_for_source"
  /** The results provider failed or hit its quota; retrying. */
  | "source_unavailable"
  /** Finalizing or paying out is overdue by more than two keeper runs. */
  | "keeper_behind"
  /** Solana RPC errors; retrying. */
  | "rpc_unavailable"
  /** The relayer that pays fees is low on SOL; payouts wait until it is topped up. */
  | "relayer_low"
  /** Disputed; a Sledge operator reviews it (and, for auto pools only, the dispute timeout applies). */
  | "arbiter_review";

export type HostQueueItem = {
  kind: "pool" | "parlay";
  id: string;
  groupId: string;
  title: string;
  reference: SettlementReference;
  state: HostQueueState;
  /** When the event entered this state. */
  since: string;
  /**
   * The next deadline that the chain or the keeper actually enforces, or null when nothing
   * happens automatically. `dueAction` says what happens at that time.
   */
  dueAt: string | null;
  /**
   * void_and_refund   needs_result: after resolveBy the keeper voids it and refunds everyone.
   * finalize          objection_window: the proposed result becomes final when the window closes.
   * proposal_stands   disputed auto-resolved pool: without an arbiter decision by the dispute
   *                   timeout, the evidence-backed proposal stands.
   * null              no automatic step: disputed creator-resolved pools and every disputed parlay
   *                   wait for a Sledge operator, so never promise a time for them.
   */
  dueAction: "void_and_refund" | "finalize" | "proposal_stands" | null;
  /** Who proposes the result: the viewer, Sledge (auto rules), or another member. */
  resolver: "you" | "sledge" | "other";
  canPropose: boolean;
  /** The proposed outcome of a pool; parlays show results per leg on the parlay itself. */
  proposed: "yes" | "no" | "void" | null;
  objections: number;
  /** Set in awaiting_payout and complete. Amounts in minor units. */
  payouts: { due: number; paid: number; amountDue: string; amountPaid: string } | null;
  delay: { reason: HostQueueDelayReason; message: string } | null;
  explorerUrl: string;
};

export type HostQueue = {
  asOf: string;
  items: HostQueueItem[];
  counts: Record<HostQueueState, number>;
};

// ---------------------------------------------------------------------------------------------
// Operators only.

export type KeeperHealth = {
  deployment: { environment: "production" | "staging" | "local"; commit: string };
  network: ChainNetwork;
  /** stopped: no run for 3 intervals. degraded: failures, overdue work or a low relayer. */
  state: "healthy" | "degraded" | "stopped";
  intervalSeconds: number;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastDurationMs: number | null;
  overdue: { proposals: number; finalizations: number; payouts: number; receipts: number };
  /** Failures in the last hour, split so a provider or RPC outage is not read as a stopped keeper. */
  failures: { rpc: number; source: number; program: number; other: number };
  retrying: number;
  relayer: { address: string; sol: number; low: boolean };
  alerts: { channel: string; lastSentAt: string | null };
};

/**
 * One recipient's entitlement in a settled market. Unique per position and recipient: a pool
 * position account is per wallet and side, so a wallet holding Yes and No has two; a parlay
 * ticket has one per co-owner slot. Repeated or concurrent keeper runs update the same record.
 */
export type SettlementEntitlement = {
  id: string;
  reference: SettlementReference;
  /** The Sledge pool or parlay id, and its question or title. */
  resourceId: string;
  title: string;
  /** refund: void, one-sided, cancelled or an unlocked ticket. payout: a winning position. */
  kind: "payout" | "refund";
  /** The pool position account, or the parlay ticket (entry) account. */
  position: string;
  /** Pools: the side of this position. Parlays: null. */
  side: "yes" | "no" | null;
  /** Parlays: the co-owner slot on the ticket (0 is the leader). Pools: null. */
  memberIndex: number | null;
  /** The wallet that owned the position when it was issued; it is paid there for good. */
  recipient: string;
  /** Minor units computed from chain state before paying (the program's own formula). */
  expected: string;
  /** Minor units from the program's Claimed / MemberPaid event; null until paid. */
  paid: string | null;
  /** The payout transaction, once sent. */
  signature: string | null;
  explorerUrl: string | null;
  paidAt: string | null;
  updatedAt: string;
};

/**
 * due      final; the keeper pays it on its next runs
 * paid     the payout transaction confirmed (final)
 * delayed  the keeper is retrying, or Sledge is checking it; `message` says which
 */
export type PayoutStatus = "due" | "paid" | "delayed";

/**
 * What a person sees about their own money: GET /pools/:id/payouts, GET /parlays/:id/payouts
 * and GET /account/payouts. Positions with nothing to pay (a losing side) have no record.
 */
export type PayoutRecord = SettlementEntitlement & {
  /** The viewer owns this entitlement (false only for a co-owner's slot on a shared ticket). */
  mine: boolean;
  status: PayoutStatus;
  /** One user-safe sentence for the status. */
  message: string;
};

/** Operators only: the same entitlement with the keeper's detail. */
export type SettlementRecord = SettlementEntitlement & {
  status: "due" | "paid" | "retrying" | "failed" | "mismatch";
  attempts: number;
  lastError: string | null;
};

export type OpsQueueItem = HostQueueItem & {
  groupName: string;
  failures: number;
  lastError: string | null;
  settlements: SettlementRecord[];
};

export type NetworkControls = {
  network: ChainNetwork;
  /**
   * Blocks every new pool, stake, parlay, ticket and co-owner share, including shares of a
   * ticket whose leader already paid. Receipts, sync, results, objections, payouts and refunds
   * keep working. If entries resume before close, the remaining co-owners can still pay; if not,
   * the ticket never locks and every funded owner is refunded by the normal settlement.
   */
  entriesPaused: boolean;
  note: string | null;
  changedAt: string | null;
};

// ---------------------------------------------------------------------------------------------
// Errors. `code` and the HTTP status stay as they are; `reason` is an optional, stable
// sub-code for the cases a screen has to branch on. Show `message` for everything else.

export type ApiErrorReason =
  | "SHARED_PARLAYS_DISABLED"
  | "REVIEW_CHANGED"
  | "APPROVAL_MISSING"
  | "WALLET_MISMATCH"
  | "MARKET_CLOSED"
  | "STAKE_OUT_OF_RANGE"
  | "ALREADY_FUNDED"
  | "LIMIT_EXCEEDED"
  | "COOLING_OFF"
  | "ENTRIES_PAUSED"
  | "PREVIOUS_PENDING"
  | "TX_NOT_CONFIRMED"
  | "TX_EFFECT_MISMATCH"
  | "RESOLVER_ONLY"
  | "OPERATOR_ONLY";

export type ApiErrorDetails = {
  /**
   * PREVIOUS_PENDING: the operation still waiting for the same action (same wallet, same pool
   * side or ticket share). Show its status from here; don't prepare again.
   */
  pending?: ChainTransaction;
};

export type ApiErrorBody = {
  code: ApiErrorCode;
  message: string;
  reason?: ApiErrorReason;
  details?: ApiErrorDetails;
};
