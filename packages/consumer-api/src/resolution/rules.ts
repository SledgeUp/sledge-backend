// Engineer A: pure rule evaluation. A rule plus a provider response gives YES / NO / VOID with
// evidence, or "pending" (try again later). Evidence is hashed canonically; the hash goes on-chain
// in the proposal's memo, and the rule hash's first 8 bytes become the pool's on-chain match_id.
import { createHash } from "node:crypto";
import type { ResolutionRule } from "@vertigo/consumer-contracts";
import type { FdMatch, FdStandings, Fetched } from "./football-data";

export type Evaluation =
  | {
      outcome: "yes" | "no" | "void";
      evidence: Record<string, unknown>;
      summary: string;
    }
  | { outcome: "pending"; retryInSec: number; reason: string };

/** JSON with sorted keys, so the same data always hashes the same. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value as object)
      .sort()
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map(
        (k) =>
          `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`,
      )
      .join(",")}}`;
  return JSON.stringify(value);
}
export const sha256 = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export const ruleHash = (rule: ResolutionRule) => sha256(canonical(rule));
/** u64 commitment stored in the pool's on-chain match_id. */
export const ruleMatchId = (rule: ResolutionRule) =>
  BigInt("0x" + ruleHash(rule).slice(0, 16));

/** When to first look for a result. */
export function firstCheckAt(rule: ResolutionRule): Date {
  if (rule.type === "table_position")
    return new Date(Date.parse(rule.asOf) + 30_000);
  return new Date(Date.parse(rule.kickoff) + 110 * 60_000);
}

export function evaluateTable(
  rule: Extract<ResolutionRule, { type: "table_position" }>,
  data: Fetched<FdStandings>,
  nowMs: number,
): Evaluation {
  if (nowMs < Date.parse(rule.asOf))
    return {
      outcome: "pending",
      retryInSec: Math.ceil((Date.parse(rule.asOf) - nowMs) / 1000),
      reason: "Table is read at the rule's time.",
    };
  if (data.fetchedAt.getTime() < Date.parse(rule.asOf))
    return {
      outcome: "pending",
      retryInSec: 30,
      reason: "Waiting for a table read after the rule's time.",
    };
  const table =
    data.body.standings.find((s) => s.type === "TOTAL")?.table ?? [];
  const row = table.find((r) => r.team.id === rule.teamId);
  if (!row)
    return {
      outcome: "pending",
      retryInSec: 600,
      reason: `${rule.team} is not in the table.`,
    };
  const ok =
    rule.op === "eq"
      ? row.position === rule.value
      : rule.op === "lte"
        ? row.position <= rule.value
        : row.position >= rule.value;
  return {
    outcome: ok ? "yes" : "no",
    summary: `${row.team.shortName ?? row.team.name} ${ordinal(row.position)} on ${row.points} pts after ${row.playedGames} games`,
    evidence: {
      provider: "football-data.org",
      endpoint: data.url,
      readAt: data.fetchedAt.toISOString(),
      season: data.body.season ?? null,
      team: { id: row.team.id, name: row.team.name, tla: row.team.tla ?? null },
      position: row.position,
      points: row.points,
      playedGames: row.playedGames,
      top: table.slice(0, 4).map((r) => ({
        position: r.position,
        team: r.team.tla ?? r.team.name,
        points: r.points,
      })),
    },
  };
}

const RESCHEDULED_MS = 12 * 3600_000;
const LIVE_STATUSES = [
  "IN_PLAY",
  "PAUSED",
  "LIVE",
  "EXTRA_TIME",
  "PENALTY_SHOOTOUT",
];

export function evaluateMatch(
  rule: Extract<ResolutionRule, { type: "football_match_result" }>,
  data: Fetched<FdMatch>,
): Evaluation {
  const m = data.body;
  const base = {
    provider: "football-data.org",
    endpoint: data.url,
    readAt: data.fetchedAt.toISOString(),
    match: {
      id: m.id,
      utcDate: m.utcDate,
      status: m.status,
      competition: m.competition?.code ?? rule.competition,
      home: m.homeTeam.name,
      away: m.awayTeam.name,
    },
  };
  if (["POSTPONED", "CANCELLED"].includes(m.status))
    return {
      outcome: "void",
      summary: `Match ${m.status.toLowerCase()}`,
      evidence: { ...base, reason: m.status },
    };
  // The rule is frozen at kickoff. A fixture the provider has moved by more than half a day is a
  // different event, so the market is voided rather than settled on it.
  const movedMs = Math.abs(Date.parse(m.utcDate) - Date.parse(rule.kickoff));
  if (movedMs > RESCHEDULED_MS)
    return {
      outcome: "void",
      summary: "Match rescheduled",
      evidence: { ...base, reason: "RESCHEDULED", ruleKickoff: rule.kickoff },
    };
  if (m.status === "AWARDED")
    return {
      outcome: "pending",
      retryInSec: 3600,
      reason:
        "Match awarded administratively; a Sledge operator decides this one.",
    };
  if (m.status !== "FINISHED") {
    const late = Date.now() - Date.parse(m.utcDate) > 4 * 3600_000;
    return {
      outcome: "pending",
      retryInSec: LIVE_STATUSES.includes(m.status)
        ? 180
        : late
          ? m.status === "SUSPENDED"
            ? 3600
            : 900
          : 300,
      reason: `Match status ${m.status}.`,
    };
  }
  // The rule settles on regular time (90' plus stoppage); extra time and penalties don't count.
  // If the match went beyond regular time and the provider hasn't published the regular-time
  // score, full time would include extra time, so wait rather than guess.
  const beyond = !!m.score.duration && m.score.duration !== "REGULAR";
  if (beyond && !m.score.regularTime)
    return {
      outcome: "pending",
      retryInSec: 900,
      reason: "Regular-time score not published yet.",
    };
  const score = beyond ? m.score.regularTime! : m.score.fullTime;
  if (score.home === null || score.away === null)
    return {
      outcome: "pending",
      retryInSec: 300,
      reason: "Final score not published yet.",
    };
  const result =
    score.home > score.away
      ? "home"
      : score.home < score.away
        ? "away"
        : "draw";
  return {
    outcome: result === rule.pick ? "yes" : "no",
    summary: `${m.homeTeam.shortName ?? m.homeTeam.name} ${score.home}–${score.away} ${m.awayTeam.shortName ?? m.awayTeam.name}`,
    evidence: {
      ...base,
      score: {
        home: score.home,
        away: score.away,
        duration: m.score.duration ?? "REGULAR",
      },
      result,
    },
  };
}

function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"],
    v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]!);
}
