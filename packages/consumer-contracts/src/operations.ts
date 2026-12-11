// Engineer A ↔ Engineer B: shared response shapes for transaction recovery, the host queue,
// keeper health and settlement records. Proposal v0 (11 Dec 2026). Agree these at the
// "before parallel implementation" checkpoint; until then fields may change, and every change
// lands here and in operations-fixtures.ts together. See docs/OPERATIONS_API.md.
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
// Transactions. The relayer signs every prepared transaction first, as fee payer, so its
// signature (the transaction id) is known before the wallet signs. The server tracks it from
// that moment and can recover the receipt without the browser.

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
 * prepared   signed by the relayer, not seen on chain yet, blockhash still valid
 * submitted  seen on chain but not confirmed yet
 * confirmed  confirmed and checked; the receipt is not recorded yet (retrying)
 * recorded   confirmed, checked and the receipt is stored (final)
 * failed     landed but the program rejected it; no collateral moved (final)
 * expired    never landed before its blockhash expired; nothing moved (final)
 * mismatch   confirmed, but the chain effect is not what was prepared; an operator reviews (final)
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
  /** The transaction id; stable from the moment it is prepared. */
  signature: string;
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
  /** Set once the signature is seen on chain. */
  explorerUrl: string | null;
  preparedAt: string;
  /** When the blockhash stops being valid (about 60–90 s after preparing). */
  expiresAt: string;
  /** When a "wait" status is worth checking again. Null for final statuses. */
  checkAfter: string | null;
  confirmedAt: string | null;
  recordedAt: string | null;
};

/** Added to every prepare response (MarketPrepared, MarketParlayPrepared) alongside `transaction`. */
export type PreparedTransactionMeta = {
  signature: string;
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
  /** Disputed; Sledge reviews it, or it resolves at the dispute timeout. */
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
   * needs_result: resolveBy (after it, the event voids and refunds everyone);
   * objection_window: when the window closes; disputed: the dispute timeout; otherwise null.
   */
  dueAt: string | null;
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

export type SettlementRecord = {
  id: string;
  reference: SettlementReference;
  kind: "payout" | "refund";
  /** The wallet that owned the position when it was issued. */
  recipient: string;
  /** Minor units computed from chain state before paying. */
  expected: string;
  /** Minor units from the program's Claimed / MemberPaid event. */
  paid: string | null;
  status: "due" | "paid" | "retrying" | "failed" | "mismatch";
  signature: string | null;
  explorerUrl: string | null;
  attempts: number;
  lastError: string | null;
  updatedAt: string;
};

export type OpsQueueItem = HostQueueItem & {
  groupName: string;
  failures: number;
  lastError: string | null;
  settlements: SettlementRecord[];
};

export type NetworkControls = {
  network: ChainNetwork;
  /** New pools, stakes, parlays, tickets and shares. Receipts, results, objections, payouts and refunds keep working. */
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
  | "ALREADY_FUNDED"
  | "LIMIT_EXCEEDED"
  | "COOLING_OFF"
  | "ENTRIES_PAUSED"
  | "PREVIOUS_PENDING"
  | "TX_NOT_CONFIRMED"
  | "TX_EFFECT_MISMATCH"
  | "RESOLVER_ONLY"
  | "OPERATOR_ONLY";

export type ApiErrorBody = { code: ApiErrorCode; message: string; reason?: ApiErrorReason };
