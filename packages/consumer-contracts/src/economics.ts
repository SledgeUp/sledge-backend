import { z } from "zod";

// Engineer A economics contract v0.1 (C1/C2). Amounts are integer minor-unit strings of
// `sandbox-credit` (scale 6, non-redeemable). Proposed in docs/consumer/engineer-a/c0; B owns
// shared schema review.
const uuid = z.string().uuid();
export const minorAmount = z.string().regex(/^\d{1,18}$/, "Use a whole amount in minor units.");
export const idempotencyKey = z.string().min(8).max(100);
const text = z.string().trim().min(3).max(500);
const windowMinutes = z.number().int().min(1).max(4320);
export const econQuestion = z
  .object({ title: z.string().trim().min(3).max(160), criteria: text, source: z.string().trim().min(3).max(200) })
  .strict();

const resolution = {
  closeAt: z.string().datetime(),
  determinationAt: z.string().datetime(),
  resolverId: uuid.nullable(), // null = the creator resolves
  reviewerId: uuid.nullable(), // null = any other group owner/host reviews disputes
  objectionMinutes: windowMinutes,
  reviewMinutes: windowMinutes,
};

export const nativePoolInput = z
  .object({
    question: econQuestion,
    category: z.string().trim().min(2).max(60),
    roomId: uuid.nullable(),
    feeBps: z.number().int().min(0).max(1000),
    creatorShareBps: z.number().int().min(0).max(10000),
    minParticipantsPerSide: z.number().int().min(1).max(10),
    minStake: minorAmount,
    maxStake: minorAmount,
    ...resolution,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (Date.parse(v.determinationAt) < Date.parse(v.closeAt))
      ctx.addIssue({ code: "custom", path: ["determinationAt"], message: "Determination must follow entry close." });
    if (BigInt(v.minStake) < 1n || BigInt(v.maxStake) < BigInt(v.minStake))
      ctx.addIssue({ code: "custom", path: ["maxStake"], message: "Stake limits are invalid." });
  });
export type NativePoolInput = z.infer<typeof nativePoolInput>;

export const nativeStakeInput = z.object({ side: z.enum(["yes", "no"]), stake: minorAmount, idempotencyKey }).strict();
export const nativeQuoteInput = z.object({ side: z.enum(["yes", "no"]), stake: minorAmount }).strict();

export const contestInput = z
  .object({
    title: z.string().trim().min(3).max(120),
    category: z.string().trim().min(2).max(60),
    questions: z.array(econQuestion).min(2).max(8),
    format: z.enum(["individual", "team"]),
    entryFee: minorAmount,
    sponsor: minorAmount,
    feeBps: z.number().int().min(0).max(1000),
    creatorShareBps: z.number().int().min(0).max(10000),
    minEntries: z.number().int().min(1).max(50),
    ...resolution,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (Date.parse(v.determinationAt) < Date.parse(v.closeAt))
      ctx.addIssue({ code: "custom", path: ["determinationAt"], message: "Determination must follow entry close." });
    if (BigInt(v.entryFee) === 0n && BigInt(v.sponsor) === 0n)
      ctx.addIssue({ code: "custom", path: ["sponsor"], message: "A free contest needs a prefunded sponsor prize." });
  });
export type ContestInput = z.infer<typeof contestInput>;

export const contestEntryInput = z
  .object({
    teamId: uuid.nullable(),
    teamVersion: z.number().int().positive().nullable(),
    label: z.string().trim().min(1).max(40),
    answers: z.array(z.enum(["yes", "no"])).min(2).max(8),
    idempotencyKey,
  })
  .strict();
export const contestFundInput = z.object({ idempotencyKey }).strict();

export const resolutionAction = z.discriminatedUnion("type", [
  z.object({ type: z.literal("close") }).strict(),
  z.object({ type: z.literal("propose"), outcomes: z.array(z.enum(["yes", "no", "void"])).min(1).max(8), evidence: text }).strict(),
  z.object({ type: z.literal("object"), reason: text }).strict(),
  z.object({ type: z.literal("review"), decision: z.enum(["uphold", "void"]), evidence: text }).strict(),
  z.object({ type: z.literal("finalize") }).strict(),
]);
export type ResolutionAction = z.infer<typeof resolutionAction>;

export type EconState = "open" | "closed" | "provisional" | "disputed" | "final" | "settled" | "refunded" | "cancelled";
export type EconBalance = { asset: "sandbox-credit"; available: string; reserved: string; granted: boolean };
export type EconProposal = {
  outcomes: ("yes" | "no" | "void")[];
  evidence: string;
  proposedBy: string;
  proposedAt: string;
  objectionUntil: string;
  objections: { by: string; reason: string; at: string }[];
  review: { by: string; decision: "uphold" | "void"; evidence: string; at: string } | null;
};
export type NativePool = {
  id: string;
  groupId: string;
  roomId: string | null;
  creatorId: string;
  question: z.infer<typeof econQuestion>;
  category: string;
  terms: NativePoolInput;
  termsDigest: string;
  state: EconState;
  closeAt: string;
  totals: { yes: string; no: string };
  participants: { yes: number; no: number };
  myEntries: { id: string; side: "yes" | "no"; stake: string; createdAt: string }[];
  canStake: boolean;
  canPropose: boolean;
  canObject: boolean;
  canReview: boolean;
  proposal: EconProposal | null;
  outcome: "yes" | "no" | "void" | null;
  settlement: unknown | null;
  myResult: { stake: string; gross: string; net: string; result: string } | null;
  version: number;
};
export type Contest = {
  id: string;
  groupId: string;
  creatorId: string;
  title: string;
  category: string;
  terms: ContestInput;
  termsDigest: string;
  state: EconState;
  entries: {
    id: string;
    label: string;
    teamId: string | null;
    status: "assembling" | "locked" | "cancelled" | "settled" | "refunded";
    lockSeq: number | null;
    roster: { userId: string; contribution: string; weight: string; funded: boolean }[];
    answers: ("yes" | "no")[] | null; // hidden from other entries until close
  }[];
  canEnter: boolean;
  canPropose: boolean;
  canObject: boolean;
  canReview: boolean;
  proposal: EconProposal | null;
  results: ("yes" | "no" | "void")[] | null;
  settlement: unknown | null;
  version: number;
};
export type EconReceipt = {
  id: string;
  kind: "grant" | "pool_stake" | "pool_payout" | "contest_entry" | "contest_payout" | "sponsor" | "refund";
  refId: string | null;
  amount: string; // signed change to the user's available balance
  createdAt: string;
};
export type VenueStatus = {
  venue: "overtime-v2";
  chain: "base";
  catalog: "leagues-only" | "markets";
  execution: "disabled" | "enabled";
  reason: string | null;
  leagues: { id: number; sport: string; label: string }[];
  checkedAt: string;
};

/** A competition listed by an external venue. Read-only and source-labelled; the default action is a link. */
export type ExternalLeague = {
  /** Normalized id: `<source>:<sourceId>`. */
  id: string;
  source: "overtime-v2";
  sourceId: number;
  sport: "Cricket" | "Soccer";
  label: string;
  /** How the venue settles: feed provider, and whether the result is regular time. */
  resolution: { feed: string | null; regularTime: boolean; scoring: string | null };
  drawAvailable: boolean;
  sourceUrl: string;
  fetchedAt: string;
};
export type ExternalCatalog = {
  source: "overtime-v2";
  /** fresh: just read; stale: the venue didn't answer, showing the last good read; unavailable: never read. */
  status: "fresh" | "stale" | "unavailable";
  fetchedAt: string | null;
  /** Why the data is stale or missing; null when fresh. */
  message: string | null;
  leagues: ExternalLeague[];
  /** Markets need an approved venue API key; until then only leagues are listed. */
  markets: { available: false; reason: string };
  /** Always a link to the source. Nothing can be placed through Sledge. */
  action: "link";
  sourceUrl: string;
};
