import { z } from "zod";

// Engineer A: event resolution. A rule binds a pool to official data (football-data.org); the
// Sledge resolver fetches the result, stores the evidence (hash committed on-chain in a memo) and
// proposes. Friends can object; the Sledge arbiter settles disputes.

export const RESOLUTION_COMPETITIONS = ["PL", "CL"] as const;
export const resolutionCompetitionName: Record<
  (typeof RESOLUTION_COMPETITIONS)[number],
  string
> = {
  PL: "Premier League",
  CL: "Champions League",
};
const team = z.string().trim().min(2).max(60);

export const resolutionRule = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("table_position"),
      competition: z.literal("PL"),
      teamId: z.number().int().positive(),
      team,
      op: z.enum(["eq", "lte", "gte"]),
      value: z.number().int().min(1).max(30),
      /** The table is read at this moment; the pool closes then. */
      asOf: z.string().datetime(),
    })
    .strict(),
  z
    .object({
      type: z.literal("football_match_result"),
      competition: z.enum(RESOLUTION_COMPETITIONS),
      matchId: z.number().int().positive(),
      home: team,
      away: team,
      pick: z.enum(["home", "draw", "away"]),
      kickoff: z.string().datetime(),
    })
    .strict(),
]);
export type ResolutionRule = z.infer<typeof resolutionRule>;
export const poolResolutionInput = z
  .object({ mode: z.literal("auto"), rule: resolutionRule })
  .strict();

/** Plain-language rule; the server writes the pool's criteria from this, never the client. */
export function describeRule(rule: ResolutionRule): {
  question: string;
  criteria: string;
} {
  if (rule.type === "table_position") {
    const at = new Date(rule.asOf).toUTCString().replace(/:\d\d GMT$/, " UTC");
    const where =
      rule.op === "eq"
        ? `exactly ${ordinal(rule.value)}`
        : rule.op === "lte"
          ? rule.value === 1
            ? "top"
            : `in the top ${rule.value}`
          : `${ordinal(rule.value)} or lower`;
    return {
      question:
        `Will ${rule.team} be ${where} of the Premier League table at ${at}?`.slice(
          0,
          160,
        ),
      criteria: `YES if ${rule.team} are ${where} in the official Premier League table (football-data.org standings) read at ${at}. NO otherwise.`,
    };
  }
  const name = resolutionCompetitionName[rule.competition];
  const pickText =
    rule.pick === "draw"
      ? `${rule.home} v ${rule.away} ends in a draw`
      : `${rule.pick === "home" ? rule.home : rule.away} beat ${rule.pick === "home" ? rule.away : rule.home}`;
  return {
    question: (rule.pick === "draw"
      ? `Will ${rule.home} v ${rule.away} end in a draw?`
      : `Will ${rule.pick === "home" ? rule.home : rule.away} beat ${rule.pick === "home" ? rule.away : rule.home}?`
    ).slice(0, 160),
    criteria: `YES if ${pickText} (${name}, full time incl. stoppage, no extra time or penalties) per football-data.org match ${rule.matchId}. VOID if postponed, suspended or cancelled.`,
  };
}
function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"],
    v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]!);
}

export type ResolutionEventKind =
  | "fetched"
  | "proposed"
  | "objected"
  | "decided"
  | "timeout"
  | "failed";
export type ResolutionEvent = {
  kind: ResolutionEventKind;
  outcome: string | null;
  reason: string | null;
  note: string | null;
  signature: string | null;
  createdAt: string;
};
export type MarketResolution = {
  mode: "auto";
  rule: ResolutionRule;
  description: string;
  source: "football-data.org";
  sourceUrl: string | null;
  status: "waiting" | "proposed" | "failed";
  outcome: "yes" | "no" | "void" | null;
  evidence: Record<string, unknown> | null;
  evidenceHash: string | null;
  fetchedAt: string | null;
  nextCheckAt: string | null;
  proposalSignature: string | null;
  oracle: {
    provider: "switchboard";
    feedId: string;
    value: string;
    signature: string;
  } | null;
  error: string | null;
};

export type FixtureOption = {
  matchId: number;
  competition: (typeof RESOLUTION_COMPETITIONS)[number];
  home: string;
  away: string;
  kickoff: string;
  status: string;
};
export type TableTeamOption = {
  teamId: number;
  team: string;
  tla: string;
  position: number;
  points: number;
};
export type ResolutionFixtures = {
  available: boolean;
  matches: FixtureOption[];
  table: TableTeamOption[];
};

export const objectionReasons = [
  "wrong-result",
  "wrong-source",
  "not-final",
  "rule-mismatch",
  "other",
] as const;
export const arbitrateInput = z
  .object({
    outcome: z.enum(["yes", "no", "void"]),
    note: z.string().trim().min(3).max(500),
  })
  .strict();
export const parlayArbitrateInput = z
  .object({
    decision: z.enum(["uphold", "void"]),
    note: z.string().trim().min(3).max(500),
  })
  .strict();

export type OpsDispute = {
  kind: "pool" | "parlay";
  id: string;
  address: string;
  groupId: string;
  groupName: string;
  question: string;
  state: "disputed" | "stalled";
  proposed: string | null;
  auto: boolean;
  closeAt: string;
  resolveBy: string;
  yesTotal: string;
  noTotal: string;
  people: number;
  explorerUrl: string;
  resolution: MarketResolution | null;
  events: (ResolutionEvent & { userName: string | null })[];
};
