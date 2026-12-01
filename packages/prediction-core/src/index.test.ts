import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  allocateJoint,
  estimatePool,
  settleContest,
  settlePool,
  splitFloor,
  type ContestEntry,
  type PoolEntry,
  type PoolOutcome,
} from "./index";

// Golden vectors from the independent exact-arithmetic C0 reference (Python Fraction).
const fixtures = JSON.parse(
  readFileSync(new URL("../../../docs/consumer/engineer-a/c0/economics/c0-fixtures.json", import.meta.url), "utf8"),
);
const B = (v: string | number) => BigInt(v);
const cases = (list: any[]): [string, any][] => list.map((c) => [c.id, c]);

describe("prediction-core reproduces the C0 fixtures exactly", () => {
  it.each(cases(fixtures.pools))("pool %s", (_id: string, c: any) => {
    const entries: PoolEntry[] = c.entries.map((e: any) => ({ ...e, stake: B(e.stake) }));
    expect(settlePool(c.terms, entries, c.outcome as PoolOutcome)).toEqual(c.expected);
  });

  it.each(cases(fixtures.poolEstimates))("estimate %s", (_id: string, c: any) => {
    const t = c.expected.asOfTotals;
    expect(estimatePool(c.terms, { yes: B(t.yes), no: B(t.no) }, c.side, B(c.expected.stake))).toEqual(c.expected);
  });

  it.each(cases(fixtures.contests))("contest %s", (_id: string, c: any) => {
    const entries: ContestEntry[] = c.entries.map((e: any) => ({
      ...e,
      roster: e.roster.map((m: any) => ({ userId: m.userId, contribution: B(m.contribution), weight: B(m.weight) })),
    }));
    expect(settleContest(c.terms, entries, c.results, B(c.sponsor))).toEqual(c.expected);
  });

  it.each(cases(fixtures.joint))("joint %s", (_id: string, c: any) => {
    const contributions = c.contributions.map((x: any) => ({ userId: x.userId, amount: B(x.amount) }));
    expect(allocateJoint(contributions, B(c.filledCost), B(c.proceeds))).toEqual(c.expected);
  });

  it("covers every fixture family", () => {
    expect([fixtures.pools.length, fixtures.poolEstimates.length, fixtures.contests.length, fixtures.joint.length]).toEqual([10, 4, 10, 6]);
  });
});

describe("conservation properties (seeded)", () => {
  let seed = 20261201n;
  const next = (max: number) => {
    seed = (seed * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n);
    return Number((seed >> 33n) % BigInt(max));
  };
  it("pools: every unit is paid, charged as fee or rounded; no winner gets back less than stake", () => {
    for (let i = 0; i < 3000; i++) {
      const entries: PoolEntry[] = Array.from({ length: next(8) + 2 }, (_, k) => ({
        entryId: "e" + k,
        ownerId: "u" + next(6),
        side: next(2) ? "yes" : "no",
        stake: B(next(100_000_000) + 1),
        status: "confirmed",
      }));
      const outcome = (["yes", "no", "void"] as const)[next(3)]!;
      const r = settlePool({ feeBps: next(1001), creatorShareBps: next(10001), minParticipantsPerSide: 1 }, entries, outcome);
      const paid = r.positions.reduce((a, p) => a + B(p.gross), 0n);
      expect(paid + B(r.fee) + B(r.rounding)).toBe(B(r.pot));
      for (const p of r.positions) if (p.result === "won") expect(B(p.gross) >= B(p.stake)).toBe(true);
    }
  });
  it("splits: remainder is always below the number of recipients", () => {
    for (let i = 0; i < 3000; i++) {
      const weights = Array.from({ length: next(7) + 1 }, () => B(next(50_000_000) + 1));
      const amount = B(next(1_000_000_000));
      const { parts, remainder } = splitFloor(amount, weights);
      expect(parts.reduce((a, b) => a + b, 0n) + remainder).toBe(amount);
      expect(remainder < B(weights.length)).toBe(true);
    }
  });
});
