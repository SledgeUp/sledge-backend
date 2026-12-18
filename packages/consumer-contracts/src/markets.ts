import type { PreparedTransactionMeta } from "./operations";
import { z } from "zod";
import { solanaAccountRef } from "./accounts";
import { poolResolutionInput, type MarketResolution, type ResolutionEvent } from "./resolution";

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
    /** Auto-resolve from official data: the Sledge resolver proposes, with evidence. */
    resolution: poolResolutionInput.optional(),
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
/** One chain-verified stake and the pool's running totals after it (no identities). */
export type MarketPoolPoint = { at: string; side: "yes" | "no"; amount: string; yes: string; no: string };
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
  /** Present when the pool auto-resolves from official data. */
  resolution: MarketResolution | null;
  /** Proposals, objections (with reasons) and arbiter decisions, oldest first. */
  resolutionEvents: ResolutionEvent[];
  /** Running Yes/No totals after each recorded stake, oldest first (the latest 200). */
  history: MarketPoolPoint[];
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
  | "roomId"
  | "createdAt"
>;
/** A transaction the Sledge relayer already signed as fee payer; the wallet adds its signature. */
/** A relayer-signed transaction for the wallet, with the operation that tracks it (see operations.ts). */
export type MarketPrepared = { transaction: string; address: string; faucet: boolean } & PreparedTransactionMeta;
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
    /** Why the member objects (objections only). */
    reason: z.string().trim().max(300).optional(),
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
  /** Confirmed on-chain claim for this share. */
  paid?: boolean;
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
  /** Aggregate from all tickets. Individual tickets are only returned to their owners. */
  aliveTickets?: number;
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

// ---------------------------------------------------------------------------
// Live match rooms, the public Explore feed and public stats. Live rooms replay real past
// matches (Cricsheet ball-by-ball cricket, StatsBomb football), clearly labelled, or follow a
// live provider. The keeper opens a micro-pool per over (cricket) or per 10-minute window
// (football) and proposes each result from the feed.
// ---------------------------------------------------------------------------

export const LIVE_FIXTURES = ["cricsheet-1415755", "statsbomb-3869685"] as const;
export const liveStartInput = z
  .object({
    fixture: z.enum(LIVE_FIXTURES),
    startAt: z.string().datetime().optional(),
    /** Cricket: seconds of real time per over. */
    overSeconds: z.number().int().min(10).max(600).default(90),
    /** Football: seconds of real time per match minute. */
    secondsPerMinute: z.number().int().min(1).max(60).default(6),
    /** Start partway through: cricket over index (0-based across both innings) or football minute index. */
    startIndex: z.number().int().min(0).default(0),
  })
  .strict();
export type LiveStartInput = z.infer<typeof liveStartInput>;

export type LiveSport = "cricket" | "football";
export type LiveOver = { n: number; runs: number; wickets: number };
export type LiveGoal = { minute: number; team: string; player: string | null; penalty: boolean };
export type LiveMatchState = {
  sport: LiveSport;
  title: string;
  home: string;
  away: string;
  status: "upcoming" | "live" | "finished";
  replay: boolean;
  source: string;
  sourceUrl: string;
  /** e.g. "South Africa 120/4 (15 ov) · need 57" or "Argentina 2–0 France". */
  scoreline: string;
  /** e.g. "2nd innings · over 16" or "37′". */
  clock: string;
  result: string | null;
  cricket?: {
    innings: 1 | 2;
    batting: string;
    runs: number;
    wickets: number;
    overs: number;
    target: number | null;
    lastOvers: LiveOver[];
  };
  football?: { minute: number; period: number; homeGoals: number; awayGoals: number; goals: LiveGoal[] };
};
export type LiveMarket = {
  slot: number;
  question: string;
  closeAt: string;
  resolvesAt: string;
  status: "creating" | "open" | "proposed" | "failed";
  outcome: "yes" | "no" | "void" | null;
  pool: MarketPoolSummary | null;
};
export type LiveMatchSummary = LiveMatchState & {
  id: string;
  groupId: string;
  startedAt: string;
  current: LiveMarket | null;
};
export type LiveMatch = LiveMatchSummary & {
  next: { question: string; opensAt: string } | null;
  markets: LiveMarket[];
};
export type ExplorePool = MarketPoolSummary & { groupName: string };
export type ExploreParlay = MarketParlaySummary & { groupName: string };
/** A real match in progress from a live provider (score only; micro-pools run on replays). */
export type LiveScore = { id: string; title: string; teams: string[]; scoreline: string; status: string; source: string };
/** Use the same exclusive cutoff for board ranking, cards, stats and entry buttons. */
export function acceptingEntries(pool: {status:string; closeAt:string}, now:number) {
  return pool.status==="open" && Date.parse(pool.closeAt)>now;
}
export type ExploreFeed = {
  asOf?: string;
  streams: StreamSummary[];
  live: LiveMatchSummary[];
  scores: LiveScore[];
  pools: ExplorePool[];
  parlays: ExploreParlay[];
};
export type PublicStats = {
  /** Ordinary confirmed pools and confirmed parlays; short-format pool activity is excluded. */
  scope: "standard-pools-and-parlays";
  cluster: string;
  asOf: string;
  wallets: number;
  groups: number;
  publicGroups: number;
  pools: number;
  /** Confirmed short-format pools excluded from activity totals. */
  livePools: number;
  parlays: number;
  stakes: number;
  tickets: number;
  /** Test USDC staked or paid for tickets, minor units. */
  volume: string;
  /** Test USDC the program has paid out, minor units. */
  paidOut: string;
  liveMatches: number;
  relayer: { address: string; sol: number; low: boolean };
};

// ---------------------------------------------------------------------------
// Group live streams (Twitch-style). A group owner or host goes live from their camera or screen
// (LiveKit WebRTC), fires quick bets that viewers back without leaving the stream, and resolves
// them on stream; viewers who staked can object. Chat and reactions travel as LiveKit data.
// ---------------------------------------------------------------------------

export const streamStartInput = z
  .object({
    title: z
      .string()
      .trim()
      .min(3)
      .refine(byteMax(80), "Keep the title under 80 characters."),
    wallet: solanaAccountRef,
  })
  .strict();
export const streamBetInput = z
  .object({
    question: z
      .string()
      .trim()
      .min(5)
      .refine(byteMax(160), "Keep the question under 160 characters."),
    closeInSeconds: z.number().int().min(60).max(300),
    wallet: solanaAccountRef,
  })
  .strict();
export const streamRemoveInput = z.object({ userId: uuid }).strict();

/** Credentials to join the stream's LiveKit room. Guests watch and read chat only. */
export type StreamToken = { url: string; token: string; identity: string; canChat: boolean; isHost: boolean };
export type StreamStart = StreamToken & { id: string };
export type StreamLeader = { label: string; net: string; wins: number };
export type StreamWin = { id: string; question: string; outcome: "yes" | "no"; winners: { label: string; gross: string }[] };
export type StreamSummary = {
  id: string;
  groupId: string;
  groupName: string;
  title: string;
  hostName: string;
  status: "live" | "ended";
  startedAt: string;
  viewers: number;
  current: MarketPoolSummary | null;
};
export type MarketStream = StreamSummary & {
  endedAt: string | null;
  isHost: boolean;
  /** Signed in and either a member or able to join (public group). */
  canBet: boolean;
  bets: MarketPoolSummary[];
  leaderboard: StreamLeader[];
  wins: StreamWin[];
};
