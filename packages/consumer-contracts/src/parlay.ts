import { z } from "zod";
import type { CatalogItem, Draft, DraftPick } from "./index";

const uuid = z.string().uuid();
export const practiceBudget = z.union([z.literal(10), z.literal(20)]);
const version = z.number().int().positive();
const binding = { reviewId: uuid, version };
export const parlayAction = z.discriminatedUnion("type", [
  z.object({ type: z.literal("start"), revision: version }).strict(),
  z
    .object({
      ...binding,
      type: z.literal("choose"),
      choice: z.enum(["participant", "observer"]),
      budget: practiceBudget.nullable(),
      allowPartial: z.boolean(),
      shareProgress: z.boolean(),
    })
    .strict(),
  z
    .object({
      ...binding,
      type: z.literal("approve"),
      quoteDigest: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .strict(),
  z
    .object({
      ...binding,
      type: z.enum(["reject", "withdraw", "lock", "cancel", "results"]),
    })
    .strict(),
  z
    .object({
      ...binding,
      type: z.literal("share"),
      shareProgress: z.boolean(),
    })
    .strict(),
  z.object({ ...binding, type: z.literal("prepare") }).strict(),
]);
export const parlayReceiptAction = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("submit"),
      scenario: z.enum(["filled", "partial", "no-fill", "unknown"]),
    })
    .strict(),
  z.object({ type: z.literal("recheck") }).strict(),
  z.object({ type: z.literal("cancel") }).strict(),
]);
export type ParlayAction = z.infer<typeof parlayAction>;
export type ParlayReceiptAction = z.infer<typeof parlayReceiptAction>;
export type ParlayLeg = DraftPick & { market: CatalogItem };
export type ParlayCapability = {
  supported: boolean;
  reason: string;
  mode: "individual-fixture" | "read-only";
};
export type ParlayChoice = {
  userId: string;
  choice: "undecided" | "participant" | "observer";
  approval: "pending" | "approved" | "rejected";
  progress: ParlayReceiptStatus | null;
};
export type ParlayQuote = {
  budget: 10 | 20;
  fee: 0;
  grossIfCorrect: number;
  partialCost: number | null;
  partialGrossIfCorrect: number | null;
  maximumLoss: number;
  expiresAt: string;
  digest: string;
};
export type ParlayReceiptStatus =
  | "reserved"
  | "submitted"
  | "unknown"
  | "filled"
  | "partial"
  | "no-fill"
  | "cancelled"
  | "settled"
  | "lost"
  | "refunded";
export type ParlayReceipt = {
  id: string;
  reviewId: string;
  draftId: string;
  groupId: string;
  title: string;
  revision: number;
  digest: string;
  legs: ParlayLeg[];
  quote: ParlayQuote;
  status: ParlayReceiptStatus;
  scenario: "filled" | "partial" | "no-fill" | "unknown" | null;
  actualCost: number | null;
  gross: number | null;
  net: number | null;
  fee: 0;
  outcomes: ("yes" | "no" | "void")[] | null;
  createdAt: string;
  updatedAt: string;
  provenance: "fixture";
  ownership: "individual";
};
export type ParlayReview = {
  id: string;
  draftId: string;
  revision: number;
  digest: string;
  version: number;
  expiresAt: string;
  status: "collecting" | "locked" | "cancelled" | "stale" | "expired";
  legs: ParlayLeg[];
  participants: ParlayChoice[];
  myQuote: ParlayQuote | null;
  myShareProgress: boolean;
  myReceipt: ParlayReceipt | null;
  outcomes: ("yes" | "no" | "void")[] | null;
};
export type ParlayWorkspace = {
  draft: Draft;
  nativeMarkets: CatalogItem[];
  capability: ParlayCapability;
  review: ParlayReview | null;
};
