// Engineer A: pure parlay helpers shared by routes, the keeper and tests. Mirrors the Sledge
// program's contest rules (programs/sledge/src/math.rs and instructions/contest.rs).
export type Pick = "yes" | "no";
export type LegResult = "pending" | "yes" | "no" | "void";

const bit = (mask: number, i: number) => Math.floor(mask / 2 ** i) % 2 === 1;

/** Picks to the program's u32 mask: bit i set means Yes on leg i. */
export function picksToMask(picks: Pick[]): number {
  if (picks.length > 32) throw new Error("At most 32 legs.");
  return picks.reduce((m, p, i) => (p === "yes" ? m + 2 ** i : m), 0);
}

export function maskToPicks(mask: number, n: number): Pick[] {
  return Array.from({ length: n }, (_, i) => (bit(mask, i) ? "yes" : "no"));
}

/** Final leg results to the (yes, void) masks `propose_results` takes. Every leg must be set. */
export function resultsToMasks(results: LegResult[]): { yes: number; void: number } {
  let yes = 0;
  let voided = 0;
  results.forEach((r, i) => {
    if (r === "pending") throw new Error(`Leg ${i + 1} has no result yet.`);
    if (r === "yes") yes += 2 ** i;
    if (r === "void") voided += 2 ** i;
  });
  return { yes, void: voided };
}

export function masksToResults(yes: number, voided: number, n: number): LegResult[] {
  return Array.from({ length: n }, (_, i) => (bit(voided, i) ? "void" : bit(yes, i) ? "yes" : "no"));
}

/** Correct picks and misses among legs with a known, non-void result. */
export function tally(picks: Pick[], results: LegResult[]): { correct: number; misses: number } {
  let correct = 0;
  let misses = 0;
  picks.forEach((p, i) => {
    const r = results[i] ?? "pending";
    if (r === "pending" || r === "void") return;
    if (p === r) correct++;
    else misses++;
  });
  return { correct, misses };
}

/**
 * Estimated whole-ticket payout if each locked ticket wins from here, as of the current tickets.
 * Perfect mode: tickets with no misses split the pot. Closest mode: tickets with the most
 * correct picks so far split it. Others get null.
 */
export function estimates(
  tickets: { picks: Pick[]; locked: boolean }[],
  results: LegResult[],
  mode: "perfect" | "closest",
  pot: bigint,
): (bigint | null)[] {
  const scored = tickets.map((t) => ({ ...tally(t.picks, results), locked: t.locked }));
  const live = scored.filter((t) => t.locked);
  if (!live.length) return tickets.map(() => null);
  const best = Math.max(...live.map((t) => t.correct));
  const wins = (t: { correct: number; misses: number; locked: boolean }) =>
    t.locked && (mode === "perfect" ? t.misses === 0 : t.correct === best);
  const count = scored.filter(wins).length;
  return scored.map((t) => (count && wins(t) ? pot / BigInt(count) : null));
}

export type ContestMoney = {
  status: "open" | "proposed" | "disputed" | "final";
  cancelled: boolean;
  feeBps: number;
  fee: string;
  entryPot: string;
  sponsorTotal: string;
  lockedEntries: number;
  scoredEntries: number;
  maxScore: number;
  winners: number;
};

/** Prize pot: final value once settled, otherwise entry pot less the expected fee plus sponsor. */
export function prizePot(c: ContestMoney): bigint {
  const entryPot = BigInt(c.entryPot);
  const fee = c.status === "final" ? BigInt(c.fee) : (entryPot * BigInt(c.feeBps)) / 10_000n;
  return entryPot - fee + BigInt(c.sponsorTotal);
}

/** What one owner of a ticket is paid, mirroring `claim_member`. Null until it is known. */
export function ownerPayout(
  c: ContestMoney,
  e: { locked: boolean; scored: boolean; score: number; shares: string[]; fundedMask: number },
  i: number,
): bigint | null {
  if (c.status !== "final") return null;
  const funded = bit(e.fundedMask, i);
  if (c.cancelled || !e.locked) return funded ? BigInt(e.shares[i]!) : 0n;
  if (c.scoredEntries < c.lockedEntries || !e.scored) return null;
  if (e.score !== c.maxScore || c.winners === 0) return 0n;
  const prize = prizePot(c) / BigInt(c.winners);
  const shares = e.shares.map(BigInt);
  const total = shares.reduce((a, b) => a + b, 0n);
  if (total === 0n) return prize / BigInt(shares.length);
  return (prize * shares[i]!) / total;
}
