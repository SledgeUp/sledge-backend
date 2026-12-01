import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parlayLegsHash } from "@vertigo/consumer-contracts";
import {
  estimates,
  maskToPicks,
  masksToResults,
  ownerPayout,
  picksToMask,
  prizePot,
  resultsToMasks,
  tally,
  type ContestMoney,
  type Pick,
} from "./parlay-math";

const final = (over: Partial<ContestMoney>): ContestMoney => ({
  status: "final",
  cancelled: false,
  feeBps: 0,
  fee: "0",
  entryPot: "30000000",
  sponsorTotal: "0",
  lockedEntries: 3,
  scoredEntries: 3,
  maxScore: 3,
  winners: 2,
  ...over,
});

describe("parlay legs hash", () => {
  it("matches an independent SHA-256 of the canonical encoding", async () => {
    const legs = [
      { question: "India win?", criteria: "Official result" },
      { question: "Kohli 50+?", criteria: "" },
    ];
    const parts = [Buffer.from("sledge-legs-v1\0")];
    for (const l of legs) {
      const b = Buffer.from(l.question + "\n" + l.criteria, "utf8");
      parts.push(Buffer.from([b.length & 0xff, b.length >> 8]), b);
    }
    const expected = createHash("sha256").update(Buffer.concat(parts)).digest("hex");
    expect(await parlayLegsHash(legs)).toBe(expected);
  });

  it("changes when a leg changes or moves", async () => {
    const a = await parlayLegsHash([{ question: "A?", criteria: "" }, { question: "B?", criteria: "" }]);
    const b = await parlayLegsHash([{ question: "B?", criteria: "" }, { question: "A?", criteria: "" }]);
    const c = await parlayLegsHash([{ question: "A?", criteria: "x" }, { question: "B?", criteria: "" }]);
    expect(new Set([a, b, c]).size).toBe(3);
  });
});

describe("masks", () => {
  it("round-trips picks up to 32 legs", () => {
    const picks: Pick[] = Array.from({ length: 32 }, (_, i) => (i % 3 === 0 ? "yes" : "no"));
    expect(maskToPicks(picksToMask(picks), 32)).toEqual(picks);
    expect(picksToMask(Array(32).fill("yes"))).toBe(4294967295);
    expect(picksToMask(["yes", "yes", "no"])).toBe(0b011);
  });

  it("encodes results with void legs", () => {
    expect(resultsToMasks(["yes", "no", "void"])).toEqual({ yes: 0b001, void: 0b100 });
    expect(masksToResults(0b001, 0b100, 3)).toEqual(["yes", "no", "void"]);
    expect(() => resultsToMasks(["yes", "pending"])).toThrow(/Leg 2/);
  });
});

describe("tally and estimates", () => {
  const tickets = [
    { picks: ["yes", "yes", "no"] as Pick[], locked: true },
    { picks: ["yes", "no", "no"] as Pick[], locked: true },
    { picks: ["yes", "yes", "yes"] as Pick[], locked: false },
  ];

  it("ignores pending and void legs", () => {
    expect(tally(["yes", "no", "yes"], ["yes", "void", "pending"])).toEqual({ correct: 1, misses: 0 });
    expect(tally(["no", "no", "yes"], ["yes", "no", "pending"])).toEqual({ correct: 1, misses: 1 });
  });

  it("perfect mode splits the pot among tickets with no misses", () => {
    expect(estimates(tickets, ["yes", "pending", "pending"], "perfect", 20_000_000n)).toEqual([10_000_000n, 10_000_000n, null]);
    expect(estimates(tickets, ["yes", "yes", "pending"], "perfect", 20_000_000n)).toEqual([20_000_000n, null, null]);
    expect(estimates(tickets, ["no", "pending", "pending"], "perfect", 20_000_000n)).toEqual([null, null, null]);
  });

  it("closest mode pays the current leaders", () => {
    expect(estimates(tickets, ["no", "yes", "pending"], "closest", 20_000_000n)).toEqual([20_000_000n, null, null]);
  });
});

describe("owner payouts mirror claim_member", () => {
  const shared = { locked: true, scored: true, score: 3, shares: ["6000000", "4000000"], fundedMask: 0b11 };

  it("splits a winning ticket's prize by shares after the fee", () => {
    const c = final({ feeBps: 1000, fee: "3000000" });
    expect(prizePot(c)).toBe(27_000_000n);
    expect(ownerPayout(c, shared, 0)).toBe(8_100_000n);
    expect(ownerPayout(c, shared, 1)).toBe(5_400_000n);
    expect(ownerPayout(c, { ...shared, score: 2 }, 0)).toBe(0n);
  });

  it("refunds funded shares when cancelled or the ticket never locked", () => {
    expect(ownerPayout(final({ cancelled: true }), { ...shared, score: 0 }, 1)).toBe(4_000_000n);
    expect(ownerPayout(final({}), { ...shared, locked: false, fundedMask: 0b01 }, 0)).toBe(6_000_000n);
    expect(ownerPayout(final({}), { ...shared, locked: false, fundedMask: 0b01 }, 1)).toBe(0n);
  });

  it("is unknown until final and fully scored", () => {
    expect(ownerPayout(final({ status: "proposed" }), shared, 0)).toBeNull();
    expect(ownerPayout(final({ scoredEntries: 2 }), shared, 0)).toBeNull();
  });

  it("estimates the pot before settlement from the fee rate", () => {
    expect(prizePot(final({ status: "open", feeBps: 500, sponsorTotal: "1000000" }))).toBe(29_500_000n);
  });
});
