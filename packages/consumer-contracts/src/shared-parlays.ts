import { z } from "zod";
import type { Draft } from "./index";
import { solanaAccountRef } from "./accounts";
import type { MarketParlay, MarketTicket } from "./markets";

const version = z.number().int().positive().max(2147483647);
const userId = z.string().uuid();
const share = z.string().regex(/^[1-9]\d{0,17}$/);
export const sharedParlayAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("choose"), parlayId: userId }).strict(),
  z
    .object({
      action: z.literal("pick"),
      revision: version,
      index: z.number().int().min(0).max(31),
      outcome: z.enum(["yes", "no"]).nullable(),
    })
    .strict(),
  z
    .object({
      action: z.literal("review"),
      revision: version,
      reviewNumber: z.number().int().nonnegative(),
      shares: z.array(z.object({ userId, share }).strict()).min(2).max(5),
    })
    .strict(),
  z
    .object({
      action: z.literal("approve"),
      reviewNumber: version,
      wallet: solanaAccountRef,
    })
    .strict(),
  z.object({ action: z.literal("revoke"), reviewNumber: version }).strict(),
]);
export const sharedParlayFunding = z
  .object({ reviewNumber: version, wallet: solanaAccountRef })
  .strict();
export type SharedParlayAction = z.infer<typeof sharedParlayAction>;
export type SharedParlayOwner = { userId: string; share: string };
export type SharedParlayReview = {
  revision: number;
  digest: string;
  picks: ("yes" | "no")[];
  owners: SharedParlayOwner[];
  label: string;
};
export type SharedParlayWorkspace = {
  draft: Draft;
  parlay: MarketParlay | null;
  reviewNumber: number;
  review: SharedParlayReview | null;
  approvals: Record<string, string>;
  entryAddress: string | null;
  ticketConflict: boolean;
  ticket: MarketTicket | null;
  canLaunch: boolean;
  progress?: {
    revision: number;
    funded: string;
    owners: { userId:string; state:"review"|"approved"|"checking"|"funded"|"unfunded"|"missed"|"lost"|"owed"|"paid" }[];
    next: "resolve"|"check"|"choose"|"review"|"approve"|"launch"|"fund"|"wait"|"receipt"|"closed";
    asOf: string;
  };
};
