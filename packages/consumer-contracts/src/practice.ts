import { z } from "zod";

// Temporary B2 fixture DTOs. A's financial contract will supply the production equivalents.
const uuid = z.string().uuid();
const text = z.string().trim().min(3).max(500);
export const answer = z.enum(["yes", "no"]);
export const outcome = z.enum(["yes", "no", "void"]);
export const questionInput = z
  .object({
    title: text,
    yesCriteria: text,
    noCriteria: text,
    source: text,
  })
  .strict();
export const practiceRoundInput = z
  .object({
    title: z.string().trim().min(3).max(120),
    kind: z.enum(["pool", "competition"]),
    category: z.string().trim().min(2).max(60),
    visibility: z.enum(["members", "open"]),
    roomId: uuid.nullable(),
    questions: z.array(questionInput).min(1).max(8),
    closeAt: z.string().datetime(),
    determinationAt: z.string().datetime(),
    minimum: z.number().int().min(1).max(8),
    funding: z.enum(["participant", "sponsor"]),
    format: z.enum(["individual", "team"]),
    feeBps: z.literal(0),
    resolver: z.enum(["source", "member"]),
    resolverId: uuid.nullable(),
    backupId: uuid.nullable(),
    reviewerId: uuid.nullable(),
    objectionHours: z.number().int().min(1).max(72),
    reviewHours: z.number().int().min(1).max(72),
    voidPolicy: z.literal("refund"),
    shareConsent: z.boolean(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (
      new Set(v.questions.map((q) => q.title.toLowerCase())).size !==
      v.questions.length
    )
      ctx.addIssue({
        code: "custom",
        message: "Each question must be distinct.",
      });
    if (Date.parse(v.determinationAt) < Date.parse(v.closeAt))
      ctx.addIssue({
        code: "custom",
        path: ["determinationAt"],
        message: "Determination must follow entry close.",
      });
    if (
      v.kind === "pool" &&
      (v.questions.length !== 1 ||
        v.funding !== "participant" ||
        v.format !== "individual" ||
        v.minimum < 2)
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Pools require one binary question, participant funding and at least two entries.",
      });
    if (v.kind === "competition" && v.questions.length < 2)
      ctx.addIssue({
        code: "custom",
        message: "Select at least two common questions.",
      });
    if (v.kind === "competition" && v.minimum > 4)
      ctx.addIssue({
        code: "custom",
        path: ["minimum"],
        message: "The practice competition supports up to four entries.",
      });
    if (
      v.resolver === "member" &&
      (!v.resolverId || !v.backupId || !v.reviewerId)
    )
      ctx.addIssue({
        code: "custom",
        message: "Choose a primary resolver, backup and independent reviewer.",
      });
    if (v.resolver === "source" && (v.resolverId || v.backupId))
      ctx.addIssue({
        code: "custom",
        message: "Source simulation has no named primary or backup.",
      });
    const roles = [v.resolverId, v.backupId, v.reviewerId].filter(Boolean);
    if (new Set(roles).size !== roles.length)
      ctx.addIssue({
        code: "custom",
        message: "Resolution roles must be distinct.",
      });
  });
export type PracticeTerms = z.infer<typeof practiceRoundInput>;
export type Answer = z.infer<typeof answer>;
export type Outcome = z.infer<typeof outcome>;
export type PracticeStatus =
  | "open"
  | "closed"
  | "provisional"
  | "disputed"
  | "final"
  | "void"
  | "settled";
export type PracticeQuote = {
  id: string;
  roundId: string;
  version: number;
  side: Answer;
  stake: 6 | 12;
  fee: 0;
  sampleYes: number;
  sampleNo: number;
  estimatedGross: number;
  estimatedNet: number;
  maximumLoss: number;
  asOf: string;
  expiresAt: string;
};
export type PracticeEntry = {
  id: string;
  label: string;
  userIds: string[];
  teamId: string | null;
  teamVersion: number | null;
  revision: number;
  answers: Answer[];
  approvals: string[];
  status: "pending" | "confirmed" | "locked" | "cancelled";
  poolQuote: PracticeQuote | null;
};
export type PracticeProposal = {
  outcomes: Outcome[];
  evidence: string;
  proposedAt: string;
  objectionUntil: string;
  reviewUntil: string;
  objectionCount: number;
  reviewed: boolean;
  recused: boolean;
  reviewEvidence: string | null;
};
export type PracticeReceipt = {
  id: string;
  roundId: string;
  groupId: string;
  title: string;
  kind: PracticeTerms["kind"];
  ownerId: string;
  entryId: string;
  status:
    | "pending"
    | "confirmed"
    | "draft"
    | "locked"
    | "final"
    | "refunded"
    | "cancelled"
    | "credited"
    | "lost";
  answers: Answer[];
  questions: {
    title: string;
    yesCriteria: string;
    noCriteria: string;
    source: string;
  }[];
  stake: number;
  estimatedGross: number | null;
  gross: number | null;
  net: number | null;
  fee: 0;
  score: number | null;
  outcome: Outcome[] | null;
  createdAt: string;
};
export type PracticeStanding = {
  label: string;
  score: number;
  correct: number;
  eligible: boolean;
};
export type PracticeRecap = {
  id: string;
  authorLabel: string;
  reason: string;
  reactionCount: number;
  reacted: boolean;
};
export type PracticeRoundSummary = {
  id: string;
  groupId: string;
  title: string;
  kind: PracticeTerms["kind"];
  category: string;
  status: PracticeStatus;
  closeAt: string;
  createdAt: string;
};
export type PracticeRound = PracticeRoundSummary & {
  provenance: "fixture";
  terms: PracticeTerms;
  version: number;
  entryCount: number;
  entryOpen: boolean;
  sideTotals: { yes: number; no: number };
  myEntries: (PracticeEntry & { myStake: number })[];
  entrants: { label: string; status: PracticeEntry["status"] }[];
  canManage: boolean;
  canPropose: boolean;
  canReview: boolean;
  canRecuse: boolean;
  canFinalize: boolean;
  proposal: PracticeProposal | null;
  myObjection: string | null;
  reviewObjections: string[];
  standings: PracticeStanding[];
  recap: PracticeRecap[];
};
export const practiceQuoteInput = z
  .object({ side: answer, stake: z.union([z.literal(6), z.literal(12)]) })
  .strict();
export const practiceAction = z.discriminatedUnion("type", [
  z.object({ type: z.literal("commit-pool"), quoteId: uuid }).strict(),
  z.object({ type: z.literal("confirm-pool"), entryId: uuid }).strict(),
  z
    .object({
      type: z.literal("join-contest"),
      teamId: uuid.nullable(),
      teamVersion: z.number().int().positive().nullable(),
    })
    .strict(),
  z
    .object({
      type: z.literal("answers"),
      entryId: uuid,
      revision: z.number().int().positive(),
      answers: z.array(answer).max(8),
    })
    .strict(),
  z
    .object({
      type: z.literal("approve"),
      entryId: uuid,
      revision: z.number().int().positive(),
    })
    .strict(),
  z
    .object({
      type: z.literal("lock"),
      entryId: uuid,
      revision: z.number().int().positive(),
    })
    .strict(),
  z.object({ type: z.literal("close") }).strict(),
  z.object({ type: z.literal("recuse") }).strict(),
  z
    .object({
      type: z.literal("propose"),
      outcomes: z.array(outcome).min(1).max(8),
      evidence: text,
    })
    .strict(),
  z.object({ type: z.literal("object"), reason: text }).strict(),
  z
    .object({
      type: z.literal("review"),
      decision: z.enum(["uphold", "void"]),
      evidence: text,
    })
    .strict(),
  z.object({ type: z.literal("finalize") }).strict(),
  z.object({ type: z.literal("expire") }).strict(),
  z.object({ type: z.literal("credit") }).strict(),
  z.object({ type: z.literal("reason"), reason: text }).strict(),
  z.object({ type: z.literal("react"), recapId: uuid }).strict(),
]);
export type PracticeAction = z.infer<typeof practiceAction>;
export const practicePreferenceInput = z
  .object({ notifications: z.boolean() })
  .strict();
