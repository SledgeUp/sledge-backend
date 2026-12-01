// Engineer A: deterministic replays of real past matches. State and micro-pool slots are pure
// functions of the fixture, the replay config and the clock, so nothing needs polling or storage.
// Cricket: one micro-pool per over ("10+ runs in over N?"). Football: one per 10-minute window
// ("Goal between 20′ and 30′?"). Each pool opens while the previous over/window is played,
// closes when its own starts, and is proposed when it ends.
import type { LiveMatchState, LiveOver } from "@vertigo/consumer-contracts";
import cricketFinal from "./fixtures/cricsheet-1415755.json";
import footballFinal from "./fixtures/statsbomb-3869685.json";

export type CricketFixture = {
  sport: "cricket";
  id: string;
  title: string;
  home: string;
  away: string;
  result: string;
  innings: { team: string; overs: LiveOver[] }[];
  source: string;
  sourceUrl: string;
};
export type FootballFixture = {
  sport: "football";
  id: string;
  title: string;
  home: string;
  away: string;
  result: string;
  periods: { period: number; start: number; end: number }[];
  goals: { period: number; minute: number; team: string; player: string | null; penalty: boolean; ownGoal: boolean }[];
  source: string;
  sourceUrl: string;
};
export type Fixture = CricketFixture | FootballFixture;
export const FIXTURES: Record<string, Fixture> = {
  [cricketFinal.id]: cricketFinal as CricketFixture,
  [footballFinal.id]: footballFinal as FootballFixture,
};

export type ReplayConfig = { startedAt: number; overSeconds: number; secondsPerMinute: number; startIndex: number };
export type Slot = {
  slot: number;
  question: string;
  criteria: string;
  opensAt: number;
  closesAt: number;
  resolvesAt: number;
  outcome: "yes" | "no" | "void";
};

export const RUNS_LINE = 10;
const ordinal = (n: number) => (n === 1 ? "1st" : n === 2 ? "2nd" : `${n}th`);

// ------------------------------------------------------------------ cricket

function cricketTimeline(f: CricketFixture) {
  return f.innings.flatMap((inn, i) => inn.overs.map((over) => ({ inn: i, team: inn.team, over })));
}

export function cricketState(f: CricketFixture, cfg: ReplayConfig, now: number): LiveMatchState {
  const tl = cricketTimeline(f);
  const elapsed = Math.floor((now - cfg.startedAt) / cfg.overSeconds);
  const c = Math.min(tl.length, cfg.startIndex + Math.max(0, elapsed));
  const status = now < cfg.startedAt ? "upcoming" : c >= tl.length ? "finished" : "live";
  const inn = c < tl.length ? tl[c]!.inn : tl[tl.length - 1]!.inn;
  const done = tl.slice(0, c).filter((x) => x.inn === inn);
  const runs = done.reduce((s, x) => s + x.over.runs, 0);
  const wickets = done.reduce((s, x) => s + x.over.wickets, 0);
  const firstInnings = tl.filter((x) => x.inn === 0).reduce((s, x) => s + x.over.runs, 0);
  const target = inn === 1 ? firstInnings + 1 : null;
  const batting = f.innings[inn]!.team;
  const need = target !== null ? Math.max(0, target - runs) : null;
  return {
    sport: "cricket",
    title: f.title,
    home: f.home,
    away: f.away,
    status,
    replay: true,
    source: f.source,
    sourceUrl: f.sourceUrl,
    scoreline: `${batting} ${runs}/${wickets} (${done.length} ov)${need !== null && status !== "finished" ? ` · need ${need}` : target !== null ? ` · target ${target}` : ""}`,
    clock: status === "finished" ? "Full time" : `${ordinal(inn + 1)} innings · over ${done.length + 1}`,
    result: status === "finished" ? f.result : null,
    cricket: {
      innings: (inn + 1) as 1 | 2,
      batting,
      runs,
      wickets,
      overs: done.length,
      target,
      lastOvers: done.slice(-6).map((x) => x.over),
    },
  };
}

export function cricketSlots(f: CricketFixture, cfg: ReplayConfig): Slot[] {
  const tl = cricketTimeline(f);
  const t = (i: number) => cfg.startedAt + (i - cfg.startIndex) * cfg.overSeconds;
  const slots: Slot[] = [];
  for (let i = cfg.startIndex + 1; i < tl.length; i++) {
    const x = tl[i]!;
    slots.push({
      slot: i,
      question: `${RUNS_LINE}+ runs in over ${x.over.n}? (${x.team})`,
      criteria: `YES if over ${x.over.n} of ${x.team}'s innings in the ${f.title} produces ${RUNS_LINE} or more runs, extras included. NO otherwise. Replayed from ${f.source} ball-by-ball data.`,
      opensAt: t(i - 1),
      closesAt: t(i),
      resolvesAt: t(i + 1),
      outcome: x.over.runs >= RUNS_LINE ? "yes" : "no",
    });
  }
  return slots;
}

// ------------------------------------------------------------------ football

function footballTimeline(f: FootballFixture) {
  return f.periods.flatMap((p) => Array.from({ length: p.end - p.start }, (_, k) => ({ period: p.period, minute: p.start + k })));
}

function footballWindows(f: FootballFixture) {
  const windows: { period: number; from: number; to: number }[] = [];
  for (const p of f.periods) {
    const regularEnd = p.period === 1 ? 45 : p.period === 2 ? 90 : p.period === 3 ? 105 : 120;
    for (let from = p.start; from < p.end; from += 10) {
      const to = from + 10 >= regularEnd ? p.end : Math.min(from + 10, p.end);
      windows.push({ period: p.period, from, to });
      if (to === p.end) break;
    }
  }
  return windows;
}

const goalsBefore = (f: FootballFixture, period: number, minute: number) =>
  f.goals.filter((g) => g.period < period || (g.period === period && g.minute < minute));

export function footballState(f: FootballFixture, cfg: ReplayConfig, now: number): LiveMatchState {
  const tl = footballTimeline(f);
  const elapsed = Math.floor((now - cfg.startedAt) / cfg.secondsPerMinute);
  const c = Math.min(tl.length, cfg.startIndex + Math.max(0, elapsed));
  const status = now < cfg.startedAt ? "upcoming" : c >= tl.length ? "finished" : "live";
  const cur = c < tl.length ? tl[c]! : { period: 5, minute: 121 };
  const goals = goalsBefore(f, cur.period, cur.minute);
  const homeGoals = goals.filter((g) => g.team === f.home).length;
  const awayGoals = goals.filter((g) => g.team === f.away).length;
  return {
    sport: "football",
    title: f.title,
    home: f.home,
    away: f.away,
    status,
    replay: true,
    source: f.source,
    sourceUrl: f.sourceUrl,
    scoreline: `${f.home} ${homeGoals}–${awayGoals} ${f.away}`,
    clock: status === "finished" ? "Full time" : `${cur.minute + 1}′${cur.period > 2 ? " · extra time" : ""}`,
    result: status === "finished" ? f.result : null,
    football: {
      minute: cur.minute + 1,
      period: cur.period,
      homeGoals,
      awayGoals,
      goals: goals.map((g) => ({ minute: g.minute + 1, team: g.team, player: g.player, penalty: g.penalty })),
    },
  };
}

export function footballSlots(f: FootballFixture, cfg: ReplayConfig): Slot[] {
  const tl = footballTimeline(f);
  const index = (period: number, minute: number) => tl.findIndex((x) => x.period === period && x.minute === minute);
  const t = (i: number) => cfg.startedAt + (i - cfg.startIndex) * cfg.secondsPerMinute;
  const ws = footballWindows(f);
  const slots: Slot[] = [];
  ws.forEach((w, k) => {
    const start = index(w.period, w.from);
    if (start <= cfg.startIndex) return;
    const end = w.to >= (f.periods.find((p) => p.period === w.period)?.end ?? w.to) ? index(w.period, w.to - 1) + 1 : index(w.period, w.to);
    const prev = k > 0 ? Math.max(cfg.startIndex, index(ws[k - 1]!.period, ws[k - 1]!.from)) : cfg.startIndex;
    const scored = f.goals.some((g) => g.period === w.period && g.minute >= w.from && g.minute < w.to);
    const label = w.to === f.periods.find((p) => p.period === w.period)?.end ? `${w.from}′ and the end of the ${w.period <= 2 ? "half" : "period"}` : `${w.from}′ and ${w.to}′`;
    slots.push({
      slot: k,
      question: `Goal between ${label}?`,
      criteria: `YES if either team scores between ${label} in the ${f.title} (penalty shootout excluded). NO otherwise. Replayed from ${f.source} event data.`,
      opensAt: t(prev),
      closesAt: t(start),
      resolvesAt: t(end),
      outcome: scored ? "yes" : "no",
    });
  });
  return slots;
}

export function replayState(f: Fixture, cfg: ReplayConfig, now: number) {
  return f.sport === "cricket" ? cricketState(f, cfg, now) : footballState(f, cfg, now);
}
export function replaySlots(f: Fixture, cfg: ReplayConfig) {
  return f.sport === "cricket" ? cricketSlots(f, cfg) : footballSlots(f, cfg);
}
/** When the replay has fully played out (last slot resolved). */
export function replayEnd(f: Fixture, cfg: ReplayConfig) {
  const tl = f.sport === "cricket" ? cricketTimeline(f).length : footballTimeline(f).length;
  return cfg.startedAt + (tl - cfg.startIndex) * (f.sport === "cricket" ? cfg.overSeconds : cfg.secondsPerMinute);
}

/** Which slots to open and which to propose right now. Pure: the keeper applies the result. */
export function plan(
  slots: Slot[],
  existing: { slot: number; status: string }[],
  now: number,
  minOpenSecs = 15,
): { create: Slot[]; propose: Slot[] } {
  const have = new Map(existing.map((e) => [e.slot, e.status]));
  return {
    create: slots.filter((s) => !have.has(s.slot) && s.opensAt <= now && s.closesAt - now >= minOpenSecs),
    propose: slots.filter((s) => have.get(s.slot) === "open" && now >= s.resolvesAt),
  };
}
