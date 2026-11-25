import type { Answer, PracticeQuote } from "@vertigo/consumer-contracts";

// Fixed illustrative C0 review vectors, independent of any real ledger.
// The review snapshot represents a sample pool (48 Yes / 40 No before entry).
const poolExamples = {
  yes: { 6: { gross: 10, net: 4 }, 12: { gross: 20, net: 8 } },
  no: { 6: { gross: 12, net: 6 }, 12: { gross: 23, net: 11 } },
} as const;
export function poolExample(side: Answer, stake: 6 | 12) {
  const example = poolExamples[side][stake];
  return {
    sampleYes: side === "yes" ? 48 + stake : 48,
    sampleNo: side === "no" ? 40 + stake : 40,
    estimatedGross: example.gross,
    estimatedNet: example.net,
    maximumLoss: stake,
    fee: 0 as const,
  };
}
// Golden sample distributions for the bounded practice competition (1–4 entries).
// The values are recorded explicitly so the presentation layer never prices an entry.
const paid: Record<number, Record<number, readonly number[]>> = {
  1: { 1: [100] },
  2: { 1: [200], 2: [100, 100] },
  3: { 1: [300], 2: [150, 150], 3: [100, 100, 100] },
  4: { 1: [400], 2: [200, 200], 3: [134, 133, 133], 4: [100, 100, 100, 100] },
};
const sponsor: Record<number, readonly number[]> = {
  1: [100],
  2: [50, 50],
  3: [34, 33, 33],
  4: [25, 25, 25, 25],
};
const teamShares: Record<number, readonly [number, number]> = {
  0: [0, 0],
  25: [15, 10],
  33: [20, 13],
  34: [20, 14],
  50: [30, 20],
  100: [60, 40],
  133: [80, 53],
  134: [80, 54],
  150: [90, 60],
  200: [120, 80],
  300: [180, 120],
  400: [240, 160],
};
export function contestExample(
  funding: "participant" | "sponsor",
  entries: number,
  winners: number,
) {
  return funding === "sponsor" ? sponsor[winners] : paid[entries]?.[winners];
}
export function ownerExample(total: number, rosterSize: number, seat: number) {
  if (rosterSize === 1) return total;
  const shares = teamShares[total];
  if (!shares || rosterSize !== 2 || seat < 0 || seat > 1)
    throw new Error("Unsupported fixture allocation.");
  return shares[seat]!;
}
export function poolResult(
  quote: PracticeQuote,
  refund: boolean,
  won: boolean,
) {
  if (refund) return { gross: quote.stake, net: 0 };
  return won
    ? { gross: quote.estimatedGross, net: quote.estimatedNet }
    : { gross: 0, net: -quote.stake };
}
