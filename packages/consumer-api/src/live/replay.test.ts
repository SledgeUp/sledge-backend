import { describe, expect, it } from "vitest";
import { faucetDecision, FAUCET_AMOUNT } from "../markets/faucet";
import { parseCurrentMatches } from "./cricketdata";
import {
  FIXTURES,
  cricketSlots,
  cricketState,
  footballSlots,
  footballState,
  plan,
  replayEnd,
  type CricketFixture,
  type FootballFixture,
  type ReplayConfig,
} from "./replay";

const cricket = FIXTURES["cricsheet-1415755"] as CricketFixture;
const football = FIXTURES["statsbomb-3869685"] as FootballFixture;
const T0 = 1_800_000_000;
const cfg = (over: Partial<ReplayConfig> = {}): ReplayConfig => ({ startedAt: T0, overSeconds: 60, secondsPerMinute: 5, startIndex: 0, ...over });

describe("cricket replay (T20 World Cup final 2024)", () => {
  it("matches the real scorecard", () => {
    const first = cricket.innings[0]!.overs.reduce((s, o) => s + o.runs, 0);
    const second = cricket.innings[1]!.overs.reduce((s, o) => s + o.runs, 0);
    expect([cricket.home, cricket.away, first, second]).toEqual(["India", "South Africa", 176, 169]);
    expect(cricket.result).toBe("India won by 7 runs");
  });

  it("advances one over per overSeconds and tracks the chase", () => {
    expect(cricketState(cricket, cfg(), T0 - 5).status).toBe("upcoming");
    const s0 = cricketState(cricket, cfg(), T0 + 1);
    expect(s0.status).toBe("live");
    expect(s0.cricket).toMatchObject({ innings: 1, batting: "India", runs: 0, overs: 0, target: null });
    const mid = cricketState(cricket, cfg(), T0 + 25 * 60 + 1); // 20 overs of India, 5 of South Africa done
    expect(mid.cricket).toMatchObject({ innings: 2, batting: "South Africa", overs: 5, target: 177 });
    expect(mid.scoreline).toMatch(/^South Africa \d+\/\d+ \(5 ov\) · need \d+$/);
    const end = cricketState(cricket, cfg(), T0 + 40 * 60 + 1);
    expect(end.status).toBe("finished");
    expect(end.result).toBe("India won by 7 runs");
  });

  it("opens a pool per over while the previous over is played and resolves it from the real over", () => {
    const slots = cricketSlots(cricket, cfg({ startIndex: 30 }));
    const first = slots[0]!;
    expect(first.slot).toBe(31);
    expect([first.opensAt, first.closesAt, first.resolvesAt]).toEqual([T0, T0 + 60, T0 + 120]);
    const over = cricket.innings[1]!.overs[11]!; // timeline index 31 = 2nd innings, over 12
    expect(first.question).toBe(`10+ runs in over 12? (South Africa)`);
    expect(first.outcome).toBe(over.runs >= 10 ? "yes" : "no");
    expect(slots.length).toBe(40 - 31);
    expect(replayEnd(cricket, cfg({ startIndex: 30 }))).toBe(T0 + 10 * 60);
  });
});

describe("football replay (FIFA World Cup final 2022)", () => {
  it("scores goals at their minutes", () => {
    expect(football.result).toBe("Argentina 3–3 France after extra time");
    const at = (minuteIndex: number) => footballState(football, cfg(), T0 + minuteIndex * 5 + 1);
    expect(at(0).scoreline).toBe("Argentina 0–0 France");
    expect(at(30).scoreline).toBe("Argentina 1–0 France");
    expect(at(40).scoreline).toBe("Argentina 2–0 France");
  });

  it("asks one window question per 10 minutes and resolves from the goals", () => {
    const slots = footballSlots(football, cfg());
    const byQuestion = Object.fromEntries(slots.map((s) => [s.question, s.outcome]));
    expect(byQuestion["Goal between 20′ and 30′?"]).toBe("yes");
    expect(byQuestion["Goal between 10′ and 20′?"]).toBe("no");
    expect(byQuestion["Goal between 75′ and 85′?"]).toBe("yes");
    for (const s of slots) expect(s.opensAt < s.closesAt && s.closesAt < s.resolvesAt).toBe(true);
  });
});

describe("plan", () => {
  const slots = cricketSlots(cricket, cfg());
  it("opens only slots whose window is live and not already claimed", () => {
    const now = T0 + 70; // over 2 in play: the pool for over 3 is open for entries
    expect(plan(slots, [], now).create.map((s) => s.slot)).toEqual([2]);
    expect(plan(slots, [{ slot: 2, status: "open" }], now).create).toEqual([]);
    expect(plan(slots, [], T0 + 119 - 10).create).toEqual([]); // too close to closing
  });
  it("proposes open slots once their over has finished, once", () => {
    const now = T0 + 3 * 60 + 1;
    expect(plan(slots, [{ slot: 2, status: "open" }], now).propose.map((s) => s.slot)).toEqual([2]);
    expect(plan(slots, [{ slot: 2, status: "proposed" }], now).propose).toEqual([]);
  });
});

describe("faucet guard", () => {
  it("tops up a flat 50 only when needed, within the daily cap", () => {
    expect(faucetDecision(20_000_000n, 5_000_000n, 0)).toEqual({ grant: false });
    expect(faucetDecision(0n, 5_000_000n, 0)).toEqual({ grant: true });
    expect(faucetDecision(0n, 5_000_000n, 3)).toMatchObject({ grant: false, code: "RATE_LIMIT" });
    expect(faucetDecision(1_000_000n, FAUCET_AMOUNT + 2_000_000n, 0)).toMatchObject({ grant: false, code: "INVALID_INPUT" });
  });
});

describe("CricketData live scores", () => {
  it("keeps matches in progress and formats the score", () => {
    const scores = parseCurrentMatches({
      data: [
        { id: "a", name: "India vs Australia", status: "Live", teams: ["India", "Australia"], score: [{ r: 120, w: 3, o: 15.2, inning: "India Inning 1" }], matchStarted: true, matchEnded: false },
        { id: "b", name: "Done", matchStarted: true, matchEnded: true },
        { id: "c", name: "Later", matchStarted: false, matchEnded: false },
      ],
    });
    expect(scores).toEqual([
      { id: "a", title: "India vs Australia", teams: ["India", "Australia"], scoreline: "India 120/3 (15.2 ov)", status: "Live", source: "CricketData.org" },
    ]);
    expect(parseCurrentMatches(null)).toEqual([]);
  });
});
