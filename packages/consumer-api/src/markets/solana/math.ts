/**
 * Exact bigint port of the on-chain payout maths (programs/sledge/src/math.rs).
 * Used for previews only; the program is authoritative.
 */
export const BPS = 10_000n;

export const bpsOf = (amount: bigint, bps: number) => (amount * BigInt(bps)) / BPS;

/** Winning payout: stake + floor((L - fee) * stake / W). */
export function winnerGross(stake: bigint, winTotal: bigint, loseTotal: bigint, fee: bigint): bigint {
  if (winTotal === 0n) return stake;
  return stake + ((loseTotal - fee) * stake) / winTotal;
}

/** Estimate for adding `stake` to a side, "as of" the current totals. */
export function estimate(stake: bigint, sideTotal: bigint, otherTotal: bigint, feeBps: number) {
  const fee = bpsOf(otherTotal, feeBps);
  const win = sideTotal + stake;
  const gross = win === 0n ? stake : stake + ((otherTotal - fee) * stake) / win;
  return {
    gross,
    net: gross - stake,
    fee,
    maxLoss: stake,
    kind: otherTotal === 0n ? ("refund_if_unchanged" as const) : ("estimate" as const),
  };
}

/** Implied multiplier for a side (gross per 1 unit staked), for display. */
export function multiplier(sideTotal: bigint, otherTotal: bigint, feeBps: number): number {
  if (sideTotal === 0n) return otherTotal === 0n ? 1 : Infinity;
  const fee = bpsOf(otherTotal, feeBps);
  return 1 + Number(otherTotal - fee) / Number(sideTotal);
}

export function formatUsdc(minor: bigint, dp = 2): string {
  const neg = minor < 0n;
  const v = neg ? -minor : minor;
  const whole = v / 1_000_000n;
  const frac = (v % 1_000_000n).toString().padStart(6, "0").slice(0, dp);
  return `${neg ? "-" : ""}${whole.toLocaleString("en-US")}${dp ? "." + frac : ""}`;
}

export function parseUsdc(text: string): bigint {
  const m = text.trim().match(/^(\d+)(?:\.(\d{0,6}))?$/);
  if (!m) throw new Error("Enter an amount like 5 or 2.50");
  return BigInt(m[1]!) * 1_000_000n + BigInt((m[2] ?? "").padEnd(6, "0") || "0");
}
