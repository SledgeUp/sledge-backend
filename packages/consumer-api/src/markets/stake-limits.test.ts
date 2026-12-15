import { describe, expect, it } from "vitest";
import { ConsumerError } from "@vertigo/consumer-contracts";
import { assertStakeAllowed } from "./stake-limits";

const pool = { status: "open" as const, closeAt: 2_000, minStake: "1000000", maxStake: "50000000" };
const refusal = (fn: () => void) => {
  try {
    fn();
  } catch (e) {
    return e instanceof ConsumerError ? { code: e.code, reason: e.reason, message: e.message } : e;
  }
  return null;
};

describe("stake limits", () => {
  it("accepts stakes inside the range while the pool is open, including the limits", () => {
    for (const amount of [1_000_000n, 25_000_000n, 50_000_000n]) expect(refusal(() => assertStakeAllowed(pool, amount, 1_999))).toBeNull();
  });
  it("refuses stakes outside the range, naming it", () => {
    for (const amount of [999_999n, 50_000_001n, 0n])
      expect(refusal(() => assertStakeAllowed(pool, amount, 1_000))).toEqual({ code: "INVALID_INPUT", reason: "STAKE_OUT_OF_RANGE", message: "Stakes on this pool are between 1 and 50 test USDC." });
  });
  it("refuses stakes at or after close, and on pools that are no longer open", () => {
    expect(refusal(() => assertStakeAllowed(pool, 5_000_000n, 2_000))).toMatchObject({ code: "CONFLICT", reason: "MARKET_CLOSED" });
    expect(refusal(() => assertStakeAllowed({ ...pool, status: "proposed" }, 5_000_000n, 1_000))).toMatchObject({ code: "CONFLICT", reason: "MARKET_CLOSED" });
  });
});
