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
