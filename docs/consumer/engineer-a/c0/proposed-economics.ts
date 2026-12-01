// Engineer A — C0 interface proposal for economics (pools, contests, results, ledger, execution).
// NOT part of any package. B moves the accepted shapes into @vertigo/consumer-contracts at the
// C0 freeze (B owns that package). Field names follow B's practice DTOs where the meaning is the
// same, so the practice adapter can be swapped without UI rewrites.
// Typecheck: node_modules/.bin/tsc -p docs/consumer/engineer-a/c0 (see C0_ARCHITECTURE.md §9).
import { z } from "zod";
import type { Catalog, Principal } from "@vertigo/consumer-contracts";

export const economicsVersion = "a-c0-economics-0.1" as const;

// ---------------------------------------------------------------- units and references
/** Unsigned integer minor units as a decimal string (USDC and sandbox credits use scale 6). */
export const minorUnits = z.string().regex(/^(0|[1-9][0-9]{0,77})$/);
export const signedMinorUnits = z.string().regex(/^(0|-?[1-9][0-9]{0,77})$/);
export const bps = z.number().int().min(0).max(10_000);
export const uuid = z.string().uuid();
export const idempotencyKey = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);
export const environment = z.enum(["sandbox", "testnet", "live"]);

export const chainRef = z
  .object({ namespace: z.enum(["eip155", "solana"]), network: z.string().min(1).max(64) })
  .strict();
export type ChainRef = z.infer<typeof chainRef>;
export const accountRef = z.object({ chain: chainRef, address: z.string().min(1).max(128) }).strict();

const assetBase = { assetId: z.string().min(1).max(64), scale: z.number().int().min(0).max(18) };
export const assetRef = z.discriminatedUnion("kind", [
  z.object({ ...assetBase, kind: z.literal("credits"), railId: z.literal("sandbox-ledger"), environment: z.literal("sandbox") }).strict(),
  z.object({ ...assetBase, kind: z.literal("token"), railId: z.string(), environment: z.enum(["testnet", "live"]), chain: chainRef, tokenAddress: z.string() }).strict(),
  z.object({ ...assetBase, kind: z.literal("provider"), railId: z.string(), environment: z.enum(["sandbox", "live"]), providerId: z.string(), currencyId: z.string() }).strict(),
]);
export type AssetRef = z.infer<typeof assetRef>;
/** Amounts carry only assetId; every read model includes its `asset` once. */
export const amount = z.object({ assetId: z.string(), minorUnits }).strict();

export const transactionRef = z
  .object({ chain: chainRef, txId: z.string(), logIndex: z.number().int().min(0).optional(), status: z.enum(["pending", "confirmed", "finalized", "failed", "unknown"]) })
  .strict();
export type TransactionRef = z.infer<typeof transactionRef>;

// ---------------------------------------------------------------- errors
/** Domain reason carried beside B's HTTP-level ApiErrorCode (CONFLICT, FORBIDDEN, ...). */
export const economicReason = z.enum([
  "NOT_A_MEMBER", "INVALID_RULES", "MARKET_CLOSED", "MARKET_PAUSED", "MINIMUM_NOT_MET", "INVALID_ENTRY",
  "ROSTER_CHANGED", "DRAFT_CHANGED", "INVALID_COMBINATION", "UNSUPPORTED_COMBINATION", "PROVIDER_UNAVAILABLE",
  "MARKET_DATA_STALE", "QUOTE_UNAVAILABLE", "QUOTE_EXPIRED", "QUOTE_CHANGED", "APPROVAL_REQUIRED",
  "INSUFFICIENT_FUNDS", "FUNDING_UNCONFIRMED", "EXECUTION_UNSUPPORTED", "EXECUTION_UNKNOWN",
  "RECONCILIATION_REQUIRED", "LIMIT_REACHED", "RESULT_DISPUTED", "ALREADY_SETTLED", "IDEMPOTENCY_CONFLICT",
  "VERSION_CONFLICT", "CONFLICTED_ROLE",
]);
export type EconomicReason = z.infer<typeof economicReason>;
/** Proposed extension of B's Envelope error: `{ code, message, reason?, retryable?, requestId? }`. */
export type EconomicError = { code: string; message: string; reason?: EconomicReason; retryable?: boolean; requestId?: string };

// ---------------------------------------------------------------- accounts and ledger
export type Balance = { asset: AssetRef; available: string; reserved: string; inPools: string; inContests: string; externalPending: string };
export type AccountSummary = { userId: string; environment: z.infer<typeof environment>; balances: Balance[]; sandboxGrant: { epoch: number; granted: boolean; amount: string } | null };
export type LedgerLine = { account: string; amount: string };
export type LedgerReceipt = { ledgerTxId: string; commandId: string; kind: string; createdAt: string; lines: LedgerLine[] };
export const sandboxGrantInput = z.object({ idempotencyKey }).strict();

// ---------------------------------------------------------------- questions and results
export const side = z.enum(["yes", "no"]);
export const outcome = z.enum(["yes", "no", "void"]);
const text = (max: number) => z.string().trim().min(1).max(max);
export const questionTerms = z
  .object({
    title: text(300),
    yesCriteria: text(1000),
    noCriteria: text(1000),
    voidCriteria: text(1000), // abandonment, postponement, rain rules, invalid source
    resolution: z.enum(["official_source", "named_resolver"]),
    sourceLabel: text(120),
    sourceUrl: z.string().url().refine((v) => v.startsWith("https://")).optional(),
    closeAt: z.string().datetime(),
    determinationAt: z.string().datetime(),
    resolverUserId: uuid,
    backupResolverUserId: uuid,
    reviewerUserId: uuid,
  })
  .strict()
  .refine((q) => q.closeAt <= q.determinationAt, "close must not be after determination")
  .refine((q) => new Set([q.resolverUserId, q.backupResolverUserId, q.reviewerUserId]).size === 3, "resolver, backup and reviewer must differ");
export type ResultStatus = "awaiting_result" | "provisional" | "disputed" | "final" | "voided";
export type ResultVersion = {
  eventId: string; version: number; outcome: z.infer<typeof outcome> | null; status: ResultStatus;
  source: "named_resolver" | "official_source" | "provider"; proposedAt: string | null;
  objectionUntil: string | null; reviewUntil: string | null; decidedAt: string | null; evidenceRefs: string[];
};
export const proposalInput = z
  .object({ eventId: uuid, eventVersion: z.number().int().min(1), outcome, evidenceRef: text(500), idempotencyKey })
  .strict();
export const objectionInput = z.object({ proposalId: uuid, reason: text(1000), evidenceRef: text(500).optional(), idempotencyKey }).strict();
export const reviewInput = z
  .object({ proposalId: uuid, decision: z.enum(["uphold", "overturn", "void"]), outcome: outcome.optional(), evidenceRef: text(500), idempotencyKey })
  .strict();

// ---------------------------------------------------------------- native pools (replaces practice pool)
export const poolRules = z
  .object({
    feeBps: bps,
    feeBasis: z.literal("losing_side"),
    creatorShareBps: bps,
    minParticipantsPerSide: z.number().int().min(1).max(50),
    minEntryStake: minorUnits,
    maxEntryStake: minorUnits,
  })
  .strict()
  .refine((r) => BigInt(r.minEntryStake) > 0n && BigInt(r.minEntryStake) <= BigInt(r.maxEntryStake), "invalid stake limits");
export const poolCreateInput = z
  .object({ groupId: uuid, roomId: uuid.optional(), assetId: z.string(), visibility: z.enum(["public", "members"]), question: questionTerms, rules: poolRules, idempotencyKey })
  .strict();
export type PoolStatus = "draft" | "open" | "entry_closed" | "awaiting_result" | "provisional" | "disputed" | "final" | "voided" | "settlement_pending" | "settled" | "refunded";
export type PoolPosition = { side: z.infer<typeof side>; stake: string; entryIds: string[]; gross: string | null; net: string | null; result: "open" | "won" | "lost" | "refunded" };
export type Pool = {
  poolId: string; groupId: string; version: number; status: PoolStatus; environment: z.infer<typeof environment>;
  asset: AssetRef; termsDigest: string; question: z.infer<typeof questionTerms>; rules: z.infer<typeof poolRules>;
  totals: { yes: string; no: string }; participants: { yes: number; no: number }; // confirmed only
  myPositions: PoolPosition[]; result: ResultVersion | null; settlement: PoolSettlement | null;
  can: { commit: boolean; propose: boolean; object: boolean; review: boolean; cancel: boolean };
};
export const stakeReviewInput = z.object({ side, stake: minorUnits, expectedVersion: z.number().int().min(1) }).strict();
/** Same meaning as PracticeQuote: estimate as of confirmed totals; receipt fixes stake, not return. */
export type StakeReview = {
  reviewId: string; poolId: string; poolVersion: number; termsDigest: string; side: z.infer<typeof side>;
  stake: string; estimatedGross: string; estimatedNet: string; estimatedFee: string; maximumLoss: string;
  kind: "estimate" | "refund_if_unchanged"; asOfTotals: { yes: string; no: string }; asOf: string; expiresAt: string;
};
export const stakeCommitInput = z.object({ reviewId: uuid, idempotencyKey }).strict();
export type PoolEntryReceipt = {
  receiptId: string; entryId: string; poolId: string; ownerId: string; side: z.infer<typeof side>; stake: string;
  status: "confirmed" | "pending_funding" | "cancelled"; termsDigest: string; environment: z.infer<typeof environment>;
  funding: TransactionRef | null; ledgerTxId: string | null; createdAt: string;
};
export type PoolSettlement = {
  status: "settled" | "refunded"; reason: "void" | "one_sided" | "minimum_not_met" | "no_winner" | "cancelled" | null;
  outcome: z.infer<typeof outcome>; pot: string; fee: string; creatorFee: string; platformFee: string; rounding: string;
  resultVersion: number; ledgerTxId: string; settledAt: string;
};

// ---------------------------------------------------------------- competitions (replaces practice contest)
export const contestRules = z
  .object({
    mode: z.enum(["individual", "team"]),
    maxTeamSize: z.number().int().min(1).max(8),
    entryFee: minorUnits, // equal for every entry; "0" for sponsored free entry
    sponsorAmount: minorUnits, // prefunded before publication; "0" if none
    feeBps: bps,
    feeBasis: z.literal("entry_fees"),
    creatorShareBps: bps,
    minEntries: z.number().int().min(1).max(1000),
    prizeBandsBps: z.array(bps).min(1).max(10).refine((b) => b.reduce((x, y) => x + y, 0) === 10_000, "bands must sum to 10000"),
  })
  .strict();
export const contestCreateInput = z
  .object({
    groupId: uuid, assetId: z.string(), visibility: z.enum(["public", "members"]),
    questions: z.array(questionTerms).min(2).max(8), entryCloseAt: z.string().datetime(), rules: contestRules, idempotencyKey,
  })
  .strict();
/** Team entry: roster snapshot from B's lockRoster; contributions sum to entryFee; weights frozen at lock. */
export const entryCreateInput = z
  .object({
    teamId: uuid.nullable(), rosterVersion: z.number().int().min(1).nullable(),
    contributions: z.array(z.object({ userId: uuid, amount: minorUnits, weight: z.number().int().min(1) }).strict()).min(1).max(8),
    idempotencyKey,
  })
  .strict();
export const entryFundInput = z.object({ termsDigest: z.string(), idempotencyKey }).strict(); // each member funds own share
export const answersInput = z.object({ expectedRevision: z.number().int().min(0), answers: z.array(side).min(2).max(8), idempotencyKey }).strict();
export const answersApproveInput = z.object({ revision: z.number().int().min(1), idempotencyKey }).strict();
export type ContestStatus = PoolStatus | "cancelled";
export type ContestEntry = {
  entryId: string; contestId: string; label: string; teamId: string | null; rosterVersion: number | null;
  members: { userId: string; contribution: string; weight: number; funded: boolean }[];
  answers: { revision: number; values: z.infer<typeof side>[]; approvedBy: string[] } | null;
  status: "funding" | "entered" | "locked" | "cancelled"; lockSeq: number | null;
};
export type Standing = { entryId: string; label: string; score: number; rank: number; tiedWith: number; prize: string | null };
export type ContestSettlement = {
  status: "settled" | "cancelled"; reason: "minimum_entries_not_met" | "all_questions_void" | null;
  entryPot: string; sponsor: string; sponsorReturned: string; fee: string; creatorFee: string; platformFee: string;
  prizePot: string; rounding: string; validQuestions: number[]; ledgerTxId: string; settledAt: string;
};
export type OwnerPayoutReceipt = {
  receiptId: string; kind: "pool" | "contest" | "venue_joint"; refId: string; ownerId: string;
  stake: string; gross: string; net: string; result: "won" | "lost" | "refunded"; environment: z.infer<typeof environment>;
  ledgerTxId: string; createdAt: string;
};

// ---------------------------------------------------------------- external catalog (extends B's catalogItem)
export type VenueCapability = { read: boolean; single: boolean; combo: boolean; jointOwnership: boolean };
/** Proposed additions to catalogItem; `executionEnabled` becomes per item via capability. */
export type CatalogMarketExtension = {
  venue: string; venueMarketId: string; outcomes: { id: string; label: string }[];
  observedPrice: { outcomeId: string; price: string; scale: number } | null; // display only, never a quote
  observedAt: string; resolvesAt: string | null; capability: VenueCapability; freshness: "fresh" | "stale" | "unavailable";
};

// ---------------------------------------------------------------- execution (C3 draft; depends on venue evidence)
export const ownershipMode = z.enum(["venue_joint", "venue_individual"]);
export const eligibilityInput = z.object({ draftId: uuid, draftRevision: z.number().int().min(1), mode: ownershipMode }).strict();
export type Eligibility = {
  executable: boolean; mode: z.infer<typeof ownershipMode>; venue: string; maxLegs: number; reasons: EconomicReason[];
  legs: { marketId: string; outcomeId: string; supported: boolean; reason: EconomicReason | null }[];
};
export const quoteInput = eligibilityInput.extend({ size: minorUnits });
export type Quote = {
  quoteId: string; venue: string; mode: z.infer<typeof ownershipMode>; size: string; maxCost: string; minGross: string;
  fees: string; expiresAt: string; observedAt: string; provenance: "provider_sandbox" | "provider_live" | "fixture";
};
export const intentInput = z
  .object({
    quoteId: uuid, draftId: uuid, draftRevision: z.number().int().min(1), mode: ownershipMode,
    participants: z.array(z.object({ userId: uuid, contribution: minorUnits }).strict()).min(1).max(32),
    bounds: z.object({ maxTotalCost: minorUnits, minGross: minorUnits, expiresAt: z.string().datetime(), allowPartial: z.boolean() }).strict(),
    idempotencyKey,
  })
  .strict();
export type IntentStatus =
  | "awaiting_approval" | "funding_pending" | "reserved" | "submit_pending" | "submitted" | "execution_unknown"
  | "filled" | "partially_filled" | "no_fill" | "cancelled_confirmed" | "reconciling" | "awaiting_settlement"
  | "credit_pending" | "settled" | "refunded";
export type Intent = {
  intentId: string; status: IntentStatus; mode: z.infer<typeof ownershipMode>; termsDigest: string; venue: string;
  draft: { draftId: string; revision: number; digest: string };
  participants: { userId: string; contribution: string; approvedDigest: string | null; reserved: boolean; used: string | null; refunded: string | null }[];
  bounds: z.infer<typeof intentInput>["bounds"]; venueRefs: { orderId: string | null; positionId: string | null; tx: TransactionRef | null };
  filledCost: string | null; proceeds: string | null;
};
export const approvalInput = z.object({ termsDigest: z.string(), idempotencyKey }).strict();

// ---------------------------------------------------------------- server-side ports and module factory
/** B's transaction handle (packages/consumer-api/src/db.ts). */
export interface Tx { query<T extends Record<string, unknown> = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> }
export interface Database extends Tx { transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> }
export type Capability = "group.read" | "market.publish" | "market.commit" | "result.propose" | "result.review" | "receipt.read";
/** B's existing socialAccess, as consumed by A inside A's transactions. */
export interface SocialAccess {
  authorize(tx: Tx, actor: Principal, capability: Capability, resource: { groupId: string; resourceId?: string }): Promise<void>;
  lockRoster(tx: Tx, actor: Principal, teamId: string, expectedVersion: number): Promise<{ teamId: string; groupId: string; version: number; userIds: readonly string[] }>;
  lockDraft(tx: Tx, actor: Principal, draftId: string, expectedRevision: number): Promise<{ draftId: string; groupId: string; revision: number; digest: string; orderedPicks: readonly unknown[] }>;
  authorizeWallet(tx: Tx, actor: Principal, account: z.infer<typeof accountRef>): Promise<void>;
}
export type PreparedChainAction = {
  commandId: string; adapter: "evm"; chain: ChainRef; signer: z.infer<typeof accountRef>;
  operation: "approve" | "commit" | "contest_entry" | "sponsor" | "intent_fund" | "claim" | "withdraw";
  expectedAsset: AssetRef; amount: string; termsDigest: string; expiresAt: string;
  request: { to: string; data: string; value: "0" }; // EVM call; Solana adapter adds its own variant later
};
export type ChainObservation = {
  ref: TransactionRef; blockNumber: string; finality: "pending" | "safe" | "finalized" | "reorged";
  event: { kind: "committed" | "entered" | "sponsored" | "claimed" | "refunded"; refId: string; account: string; amount: string } | null;
};
export interface ChainPort {
  prepare(input: { commandId: string; operation: PreparedChainAction["operation"]; signer: z.infer<typeof accountRef>; refId: string; amount: string; termsDigest: string }): Promise<PreparedChainAction>;
  observe(fromCursor: string): Promise<{ observations: ChainObservation[]; nextCursor: string }>;
}
export interface VenuePort {
  readonly venue: string;
  readCatalog(input: { cursor?: string; categories: string[] }): Promise<{ markets: (Catalog["items"][number] & CatalogMarketExtension)[]; nextCursor: string | null; asOf: string }>;
  checkEligibility(legs: { marketId: string; outcomeId: string }[], mode: z.infer<typeof ownershipMode>): Promise<Eligibility>;
  quote(input: { legs: { marketId: string; outcomeId: string }[]; size: string; mode: z.infer<typeof ownershipMode> }): Promise<Quote>;
  lookupOrder(input: { clientOrderId: string }): Promise<{ status: "unknown" | "open" | "filled" | "partially_filled" | "cancelled" | "rejected"; filledCost: string; orderId: string | null }>;
  readSettlement(input: { positionId: string }): Promise<{ status: "open" | "won" | "lost" | "void" | "partial_void"; proceeds: string | null; settledAt: string | null }>;
}
export type EconomicsDeps = {
  db: Database; social: SocialAccess; environment: z.infer<typeof environment>; now: () => Date;
  chain?: ChainPort; venue?: VenuePort; notify: (tx: Tx, fact: { kind: string; groupId: string; recipients: string[]; refId: string }) => Promise<void>;
};
/** Matches B's createConsumerApi options: mountEconomics(app, db), drainJobs, readPublicCatalog. */
export type EconomicsModule = {
  mount(app: { get: (...args: never[]) => unknown; post: (...args: never[]) => unknown }, db: Database): void;
  drainJobs(): Promise<{ claimed: number; completed: number; failed: number; deadLettered: number }>;
  readPublicCatalog(): Promise<Catalog>;
};
export declare function createEconomics(deps: EconomicsDeps): EconomicsModule;
