import { describe, expect, it } from "vitest";
import { standings } from "./streams-math";

const U = 1_000_000n;
const pool = (id: string, outcome: string, yes: bigint, no: bigint, settlement = "settled") => ({
  id,
  question: `Q ${id}?`,
  settlement,
  outcome,
  yesTotal: yes.toString(),
  noTotal: no.toString(),
  feeBps: 0,
});
const stake = (poolId: string, userId: string, side: "yes" | "no", amount: bigint) => ({ poolId, userId, label: userId, side, amount: amount.toString() });

describe("stream standings", () => {
  it("pays winners the losing side pro rata and ranks by net", () => {
    const { leaderboard, wins } = standings(
      [pool("p1", "yes", 10n * U, 5n * U)],
      [stake("p1", "maya", "yes", 6n * U), stake("p1", "rohan", "yes", 4n * U), stake("p1", "ali", "no", 5n * U)],
    );
    expect(wins).toEqual([{ id: "p1", question: "Q p1?", outcome: "yes", winners: [{ label: "maya", gross: "9000000" }, { label: "rohan", gross: "6000000" }] }]);
    expect(leaderboard).toEqual([
      { label: "maya", net: "3000000", wins: 1 },
      { label: "rohan", net: "2000000", wins: 1 },
      { label: "ali", net: "-5000000", wins: 0 },
    ]);
  });

  it("nets refunds and unsettled pools to zero and sums across bets", () => {
    const { leaderboard, wins } = standings(
      [pool("p1", "no", 2n * U, 2n * U), pool("p2", "yes", 3n * U, 0n, "refundOneSided"), pool("p3", "pending", 1n * U, 1n * U, "pending")],
      [stake("p1", "maya", "no", 2n * U), stake("p1", "ali", "yes", 2n * U), stake("p2", "ali", "yes", 3n * U), stake("p3", "maya", "yes", U)],
    );
    expect(wins.map((w) => w.id)).toEqual(["p1"]);
    expect(leaderboard).toEqual([
      { label: "maya", net: "2000000", wins: 1 },
      { label: "ali", net: "-2000000", wins: 0 },
    ]);
  });

  it("charges the fee on the losing side only", () => {
    const { wins } = standings([{ ...pool("p1", "yes", 10n * U, 10n * U), feeBps: 1000 }], [stake("p1", "maya", "yes", 10n * U), stake("p1", "ali", "no", 10n * U)]);
    expect(wins[0]!.winners[0]!.gross).toBe("19000000");
  });
});
