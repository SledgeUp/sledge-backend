import { z } from "zod";
import { solanaAccountRef } from "./accounts";

// Engineer A: native pools settled by the Sledge program on Solana. Amounts are integer
// minor-unit strings (test USDC, 6 decimals); never JS numbers for money.
const uuid = z.string().uuid();
const minor = z.string().regex(/^\d{1,15}$/, "Use a whole amount in minor units.");
const byteMax = (max: number) => (v: string) => new TextEncoder().encode(v).length <= max;

export const marketPoolInput = z
  .object({
    question: z
      .string()
      .trim()
      .min(5)
      .refine(byteMax(160), "Keep the question under 160 characters."),
    criteria: z.string().trim().min(3).max(500),
    source: z.string().trim().min(3).max(200),
    category: z.enum(["Cricket", "Football", "Other"]),
    roomId: uuid.nullable(),
    closeAt: z.string().datetime(),
    objectionMinutes: z.number().int().min(1).max(4320),
    minStake: minor,
    maxStake: minor,
    kind: z.enum(["standard", "live"]),
    matchRef: z.string().trim().max(80).nullable(),
    wallet: solanaAccountRef,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (BigInt(v.minStake) < 1n || BigInt(v.maxStake) < BigInt(v.minStake))
      ctx.addIssue({ code: "custom", path: ["maxStake"], message: "Stake limits are invalid." });
  });
export type MarketPoolInput = z.infer<typeof marketPoolInput>;

export const marketStakeInput = z
  .object({ side: z.enum(["yes", "no"]), amount: minor, wallet: solanaAccountRef })
  .strict();
export const marketProposeInput = z
  .object({ outcome: z.enum(["yes", "no", "void"]), wallet: solanaAccountRef })
  .strict();
export const marketWalletInput = z.object({ wallet: solanaAccountRef }).strict();
export const marketConfirmInput = z
  .object({ signature: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,90}$/) })
  .strict();

export type MarketStatus = "pending" | "open" | "closed" | "proposed" | "disputed" | "final";
export type MarketOutcome = "pending" | "yes" | "no" | "void";
export type MarketPosition = { label: string; side: "yes" | "no"; stake: string; mine: boolean };
export type MarketPool = {
  id: string;
  address: string;
  groupId: string;
  roomId: string | null;
  creatorName: string;
  question: string;
  criteria: string;
  source: string;
  category: string;
  kind: "standard" | "live";
  matchRef: string | null;
  cluster: string;
  explorerUrl: string;
  shareUrl: string;
  status: MarketStatus;
  proposed: MarketOutcome;
  outcome: MarketOutcome;
  settlement: "pending" | "settled" | "refundVoid" | "refundOneSided" | "refundMinimumNotMet";
  closeAt: string;
  objectionEndsAt: string | null;
  resolveBy: string;
  yesTotal: string;
  noTotal: string;
  yesPeople: number;
  noPeople: number;
  feeBps: number;
  minStake: string;
  maxStake: string;
  resolver: string;
  canPropose: boolean;
  canObject: boolean;
  positions: MarketPosition[];
  myStake: { yes: string; no: string };
  paidOut: string;
  createdAt: string;
};
export type MarketPoolSummary = Pick<
  MarketPool,
  | "id"
  | "address"
  | "groupId"
  | "question"
  | "category"
  | "kind"
  | "status"
  | "outcome"
  | "closeAt"
  | "yesTotal"
  | "noTotal"
  | "yesPeople"
  | "noPeople"
  | "shareUrl"
>;
/** A transaction the Sledge relayer already signed as fee payer; the wallet adds its signature. */
export type MarketPrepared = { transaction: string; address: string; faucet: boolean };
export type MarketReceipt = {
  id: string;
  poolId: string;
  address: string;
  groupId: string;
  question: string;
  side: "yes" | "no";
  amount: string;
  signature: string;
  explorerUrl: string;
  status: MarketStatus;
  outcome: MarketOutcome;
  createdAt: string;
};

// ---------------------------------------------------------------------------
// Parlays: Sledge program contests with Yes/No legs. Leg text lives off-chain; the program
// stores `legs_hash` (see `parlayLegsHash`). A ticket is an on-chain entry with a pick for
// every leg and up to five owners who each fund a share.
// ---------------------------------------------------------------------------

/** App cap on legs per parlay. The program allows up to 32. */
export const PARLAY_MAX_LEGS = 10;
export const PARLAY_MAX_OWNERS = 5;

export const parlayLegInput = z
  .object({
    question: z
      .string()
      .trim()
      .min(3)
      .refine(byteMax(160), "Keep each leg under 160 characters."),
    criteria: z.string().trim().max(500),
  })
  .strict();
export type ParlayLegInput = z.infer<typeof parlayLegInput>;

export const marketParlayInput = z
  .object({
    title: z
      .string()
      .trim()
      .min(3)
      .refine(byteMax(64), "Keep the title under 64 characters."),
    legs: z.array(parlayLegInput).min(2).max(PARLAY_MAX_LEGS),
    entryFee: minor,
    mode: z.enum(["perfect", "closest"]),
    closeAt: z.string().datetime(),
    objectionMinutes: z.number().int().min(1).max(4320),
    maxTeam: z.number().int().min(1).max(PARLAY_MAX_OWNERS),
    wallet: solanaAccountRef,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (BigInt(v.entryFee) < 1n)
      ctx.addIssue({ code: "custom", path: ["entryFee"], message: "Set a ticket price." });
  });
export type MarketParlayInput = z.infer<typeof marketParlayInput>;

export const parlayTicketInput = z
  .object({
    label: z
      .string()
      .trim()
      .min(1)
      .refine(byteMax(32), "Keep the ticket name under 32 characters."),
    picks: z.array(z.enum(["yes", "no"])).min(2).max(32),
    /** Your own share of the ticket price. */
    share: minor,
    /** Other group members who co-own the ticket, each with their share. */
    coOwners: z
      .array(z.object({ userId: uuid, share: minor }).strict())
      .max(PARLAY_MAX_OWNERS - 1),
    wallet: solanaAccountRef,
  })
  .strict();
export type ParlayTicketInput = z.infer<typeof parlayTicketInput>;

export const parlayLegResultInput = z
  .object({ outcome: z.enum(["yes", "no", "void"]).nullable(), wallet: solanaAccountRef })
  .strict();
export const parlayReceiptInput = z
  .object({
    signature: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,90}$/),
    wallet: solanaAccountRef,
    kind: z.enum(["create", "ticket", "fund", "propose", "object"]),
    /** The ticket (entry account) for ticket and fund receipts. */
    entry: z
      .string()
      .regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/)
      .optional(),
  })
  .strict();

export type ParlayMode = "perfect" | "closest";
export type ParlayLegResult = "pending" | "yes" | "no" | "void";
/** pending: not settled; settled: winners paid; noWinner: perfect-only with no perfect ticket
 * (full refund); cancelled: every leg void or too few tickets (full refund). */
export type ParlaySettlement = "pending" | "settled" | "noWinner" | "cancelled";
export type MarketParlayLeg = {
  index: number;
  question: string;
  criteria: string;
  result: ParlayLegResult;
  /** Where the result comes from: the resolver's live call, the on-chain proposal, or final. */
  stage: "pending" | "live" | "proposed" | "final";
};
export type MarketTicketOwner = {
  label: string;
  wallet: string;
  share: string;
  funded: boolean;
  mine: boolean;
  /** Final payout (prize share or refund) once settled. */
  payout: string | null;
};
export type MarketTicket = {
  address: string;
  label: string;
  picks: ("yes" | "no")[];
  owners: MarketTicketOwner[];
  locked: boolean;
  /** Correct picks among legs with a known result. */
  correct: number;
  /** Still able to win given the known results. */
  alive: boolean;
  /** On-chain score once settled. */
  score: number | null;
  /** Estimated whole-ticket payout if it wins from here, as of current tickets. */
  estimate: string | null;
  mine: boolean;
  canFund: boolean;
};
export type MarketParlaySummary = {
  id: string;
  address: string;
  groupId: string;
  title: string;
  mode: ParlayMode;
  legCount: number;
  entryFee: string;
  status: MarketStatus;
  settlement: ParlaySettlement;
  closeAt: string;
  ticketCount: number;
  pot: string;
  shareUrl: string;
};
export type MarketParlay = MarketParlaySummary & {
  creatorName: string;
  cluster: string;
  explorerUrl: string;
  /** `legs_hash` as stored on-chain (hex). Recompute with `parlayLegsHash(legs)` to check. */
  legsHash: string;
  /** The backend's check that the stored leg text hashes to the on-chain value. */
  legsVerified: boolean;
  legs: MarketParlayLeg[];
  maxTeam: number;
  objectionEndsAt: string | null;
  resolveBy: string;
  resolver: string;
  canBuy: boolean;
  canSetResults: boolean;
  canPropose: boolean;
  canObject: boolean;
  tickets: MarketTicket[];
  maxScore: number | null;
  winners: number;
  paidOut: string;
  createdAt: string;
};
export type MarketParlayPrepared = MarketPrepared & { entry?: string };
export type MarketParlayReceipt = {
  id: string;
  parlayId: string;
  address: string;
  groupId: string;
  title: string;
  kind: "ticket" | "fund";
  entry: string | null;
  amount: string;
  signature: string;
  explorerUrl: string;
  status: MarketStatus;
  settlement: ParlaySettlement;
  createdAt: string;
};

/**
 * Canonical commitment to a parlay's legs, stored on-chain as `legs_hash`:
 * SHA-256("sledge-legs-v1\0" || for each leg: u16le(len) || utf8(question + "\n" + criteria)).
 * Returns lowercase hex. Runs in Node 20+ and browsers (WebCrypto).
 */
export async function parlayLegsHash(legs: { question: string; criteria: string }[]): Promise<string> {
  const te = new TextEncoder();
  const parts: Uint8Array[] = [te.encode("sledge-legs-v1\0")];
  for (const leg of legs) {
    const bytes = te.encode(leg.question.trim() + "\n" + leg.criteria.trim());
    if (bytes.length > 0xffff) throw new Error("Leg text is too long.");
    parts.push(Uint8Array.of(bytes.length & 0xff, bytes.length >> 8), bytes);
  }
  const data = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    data.set(p, at);
    at += p.length;
  }
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", data));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}
