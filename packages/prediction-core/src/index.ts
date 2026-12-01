// @vertigo/prediction-core: pure economic rules for native pools, competitions and jointly held
// venue positions (Engineer A, C1). Integer minor units only (bigint); every payout, refund and
// split rounds down, and each remainder is reported so it can be posted to `rounding:<asset>`.
// No database, RPC, provider or UI imports. Output shapes match the C0 golden fixtures
// (docs/consumer/engineer-a/c0/economics/c0-fixtures.json, schema a-c0-economics-0.1) exactly.

export const BPS = 10_000n;
export type Side = "yes" | "no";
export type PoolOutcome = Side | "void";
const s = (n: bigint) => n.toString();
const other = (side: Side): Side => (side === "yes" ? "no" : "yes");

/** Split `amount` by integer weights, each part floored; returns the parts and the remainder. */
export function splitFloor(amount: bigint, weights: readonly bigint[]): { parts: bigint[]; remainder: bigint } {
  const total = weights.reduce((a, w) => a + w, 0n);
  if (total === 0n) throw new Error("zero weights");
  const parts = weights.map((w) => (amount * w) / total);
  const remainder = amount - parts.reduce((a, p) => a + p, 0n);
  const positive = weights.filter((w) => w > 0n).length;
  if (remainder < 0n || remainder >= BigInt(Math.max(1, positive))) throw new Error("split remainder out of range");
  return { parts, remainder };
}

// ------------------------------------------------------------------ native pools

export type PoolTerms = {
  feeBps: number;
  creatorShareBps: number;
  minParticipantsPerSide: number;
};
export type PoolEntry = { entryId: string; ownerId: string; side: Side; stake: bigint; status: "confirmed" | "pending" | "cancelled" };
export type PoolPositionResult = {
  ownerId: string;
  side: Side;
  entryIds: string[];
  stake: string;
  gross: string;
  net: string;
  result: "won" | "lost" | "refunded";
};
export type PoolSettlement = {
  status: "settled" | "refunded";
  reason: null | "void" | "one_sided" | "minimum_not_met" | "no_winner";
  outcome: PoolOutcome;
  totals: { yes: string; no: string };
  pot: string;
  fee: string;
  creatorFee: string;
  platformFee: string;
  rounding: string;
  positions: PoolPositionResult[];
  excludedEntryIds: string[];
};

/** Confirmed entries aggregated into (owner, side) positions, in first-entry order. */
export function poolPositions(entries: readonly PoolEntry[]) {
  const map = new Map<string, { ownerId: string; side: Side; stake: bigint; entryIds: string[] }>();
  for (const e of entries) {
    if (e.status !== "confirmed") continue;
    const key = e.ownerId + "\u0000" + e.side;
    const p = map.get(key) ?? { ownerId: e.ownerId, side: e.side, stake: 0n, entryIds: [] };
    p.stake += e.stake;
    p.entryIds.push(e.entryId);
    map.set(key, p);
  }
  return [...map.values()];
}

/** Pari-mutuel settlement: winners get stake + floor((L - fee) * stake / W); fee from the losing side only. */
export function settlePool(terms: PoolTerms, entries: readonly PoolEntry[], outcome: PoolOutcome): PoolSettlement {
  const positions = poolPositions(entries);
  const totals = { yes: 0n, no: 0n };
  const people = { yes: new Set<string>(), no: new Set<string>() };
  for (const p of positions) {
    totals[p.side] += p.stake;
    people[p.side].add(p.ownerId);
  }
  const pot = totals.yes + totals.no;
  const excluded = entries.filter((e) => e.status !== "confirmed").map((e) => e.entryId);
  const wire = { yes: s(totals.yes), no: s(totals.no) };
  const refund = (reason: NonNullable<PoolSettlement["reason"]>): PoolSettlement => ({
    status: "refunded",
    reason,
    outcome,
    totals: wire,
    pot: s(pot),
    fee: "0",
    creatorFee: "0",
    platformFee: "0",
    rounding: "0",
    positions: positions.map((p) => ({ ownerId: p.ownerId, side: p.side, entryIds: p.entryIds, stake: s(p.stake), gross: s(p.stake), net: "0", result: "refunded" })),
    excludedEntryIds: excluded,
  });
  if (outcome === "void") return refund("void");
  const fewest = Math.min(people.yes.size, people.no.size);
  if (fewest === 0) return refund("one_sided");
  if (fewest < terms.minParticipantsPerSide) return refund("minimum_not_met");
  const win = totals[outcome];
  const lose = totals[other(outcome)];
  if (win === 0n) return refund("no_winner");
  const fee = (lose * BigInt(terms.feeBps)) / BPS;
  const creatorFee = (fee * BigInt(terms.creatorShareBps)) / BPS;
  const profit = lose - fee;
  let paid = 0n;
  let winners = 0;
  const rows = positions.map((p): PoolPositionResult => {
    const won = p.side === outcome;
    const gross = won ? p.stake + (profit * p.stake) / win : 0n;
    if (won) {
      winners++;
      if (gross < p.stake) throw new Error("a winner would receive less than stake");
    }
    paid += gross;
    return { ownerId: p.ownerId, side: p.side, entryIds: p.entryIds, stake: s(p.stake), gross: s(gross), net: s(gross - p.stake), result: won ? "won" : "lost" };
  });
  const rounding = pot - fee - paid;
  if (rounding < 0n || rounding >= BigInt(Math.max(1, winners))) throw new Error("pool rounding out of range");
  return {
    status: "settled",
    reason: null,
    outcome,
    totals: wire,
    pot: s(pot),
    fee: s(fee),
    creatorFee: s(creatorFee),
    platformFee: s(fee - creatorFee),
    rounding: s(rounding),
    positions: rows,
    excludedEntryIds: excluded,
  };
}

export type PoolEstimate = {
  kind: "estimate" | "refund_if_unchanged";
  stake: string;
  estimatedGross: string;
  estimatedNet: string;
  maximumLoss: string;
  asOfTotals: { yes: string; no: string };
  estimatedFee: string;
};
/** Estimate for adding `stake` to `side` against the current confirmed totals. Never a guarantee. */
export function estimatePool(terms: Pick<PoolTerms, "feeBps">, totals: { yes: bigint; no: bigint }, side: Side, stake: bigint): PoolEstimate {
  const win = totals[side] + stake;
  const lose = totals[other(side)];
  const fee = (lose * BigInt(terms.feeBps)) / BPS;
  const gross = stake + ((lose - fee) * stake) / win;
  return {
    kind: lose === 0n ? "refund_if_unchanged" : "estimate",
    stake: s(stake),
    estimatedGross: s(gross),
    estimatedNet: s(gross - stake),
    maximumLoss: s(stake),
    asOfTotals: { yes: s(totals.yes), no: s(totals.no) },
    estimatedFee: s(fee),
  };
}

// ------------------------------------------------------------------ competitions

export type ContestTerms = {
  feeBps: number;
  creatorShareBps: number;
  minEntries: number;
  prizeBandsBps: readonly number[];
  minQuestions: number;
  maxQuestions: number;
};
export type RosterMember = { userId: string; contribution: bigint; weight: bigint };
export type ContestEntry = { entryId: string; label: string; lockSeq: number; answers: readonly Side[]; roster: readonly RosterMember[] };
export type ContestSettlement = {
  status: "settled" | "cancelled";
  reason: null | "minimum_entries_not_met" | "all_questions_void";
  entryPot: string;
  sponsor: string;
  sponsorReturned: string;
  fee: string;
  creatorFee: string;
  platformFee: string;
  prizePot: string;
  rounding: string;
  validQuestions?: number[];
  standings: { entryId: string; label: string; score: number; rank: number; tiedWith: number; prize: string }[];
  owners: { entryId: string; userId: string; contribution: string; weight?: number; gross: string; net: string; result: "won" | "lost" | "refunded" }[];
};

/** Common question set; void questions dropped for everyone; prize bands (default winner takes all) with equal tie splits. */
export function settleContest(terms: ContestTerms, entries: readonly ContestEntry[], results: readonly PoolOutcome[], sponsor: bigint): ContestSettlement {
  const nQ = results.length;
  if (nQ < terms.minQuestions || nQ > terms.maxQuestions) throw new Error("question count out of range");
  const entryPot = entries.flatMap((e) => e.roster).reduce((a, m) => a + m.contribution, 0n);
  const valid = results.map((r, i) => (r === "void" ? -1 : i)).filter((i) => i >= 0);
  const cancel = (reason: NonNullable<ContestSettlement["reason"]>): ContestSettlement => ({
    status: "cancelled",
    reason,
    entryPot: s(entryPot),
    sponsor: s(sponsor),
    sponsorReturned: s(sponsor),
    fee: "0",
    creatorFee: "0",
    platformFee: "0",
    prizePot: "0",
    rounding: "0",
    standings: [],
    owners: entries.flatMap((e) => e.roster.map((m) => ({ entryId: e.entryId, userId: m.userId, contribution: s(m.contribution), gross: s(m.contribution), net: "0", result: "refunded" as const }))),
  });
  if (entries.length < terms.minEntries) return cancel("minimum_entries_not_met");
  if (!valid.length) return cancel("all_questions_void");
  const fee = (entryPot * BigInt(terms.feeBps)) / BPS;
  const creatorFee = (fee * BigInt(terms.creatorShareBps)) / BPS;
  const prizePot = entryPot - fee + sponsor;
  let rounding = 0n;
  const score = new Map(entries.map((e) => [e.entryId, valid.filter((i) => e.answers[i] === results[i]).length]));
  const order = [...entries].sort((a, b) => score.get(b.entryId)! - score.get(a.entryId)! || a.lockSeq - b.lockSeq);
  const groups: ContestEntry[][] = [];
  for (const e of order) {
    const last = groups[groups.length - 1];
    if (last && score.get(last[0]!.entryId) === score.get(e.entryId)) last.push(e);
    else groups.push([e]);
  }
  const bands = terms.prizeBandsBps.map(BigInt);
  if (bands.reduce((a, b) => a + b, 0n) !== BPS) throw new Error("bands must sum to 10000");
  const split = splitFloor(prizePot, bands);
  let bandAmounts = split.parts;
  rounding += split.remainder;
  if (entries.length < bandAmounts.length) {
    bandAmounts[0] = bandAmounts[0]! + bandAmounts.slice(entries.length).reduce((a, b) => a + b, 0n);
    bandAmounts = bandAmounts.slice(0, entries.length);
  }
  const prize = new Map<string, bigint>();
  const standings: ContestSettlement["standings"] = [];
  let pos = 0;
  groups.forEach((g, i) => {
    const amount = bandAmounts.slice(pos, pos + g.length).reduce((a, b) => a + b, 0n);
    pos += g.length;
    const shares = amount ? splitFloor(amount, g.map(() => 1n)) : { parts: g.map(() => 0n), remainder: 0n };
    rounding += shares.remainder;
    g.forEach((e, k) => {
      prize.set(e.entryId, shares.parts[k]!);
      standings.push({ entryId: e.entryId, label: e.label, score: score.get(e.entryId)!, rank: i + 1, tiedWith: g.length - 1, prize: s(shares.parts[k]!) });
    });
  });
  const owners: ContestSettlement["owners"] = [];
  for (const e of entries) {
    const p = prize.get(e.entryId)!;
    const weights = e.roster.map((m) => m.weight);
    const parts = p ? splitFloor(p, weights) : { parts: weights.map(() => 0n), remainder: 0n };
    rounding += parts.remainder;
    e.roster.forEach((m, k) => {
      const gross = parts.parts[k]!;
      owners.push({ entryId: e.entryId, userId: m.userId, contribution: s(m.contribution), weight: Number(m.weight), gross: s(gross), net: s(gross - m.contribution), result: gross > 0n ? "won" : "lost" });
    });
  }
  const paid = owners.reduce((a, o) => a + BigInt(o.gross), 0n);
  if (paid + fee + rounding !== entryPot + sponsor) throw new Error("contest conservation failed");
  return {
    status: "settled",
    reason: null,
    entryPot: s(entryPot),
    sponsor: s(sponsor),
    sponsorReturned: "0",
    fee: s(fee),
    creatorFee: s(creatorFee),
    platformFee: s(fee - creatorFee),
    prizePot: s(prizePot),
    rounding: s(rounding),
    validQuestions: valid,
    standings,
    owners,
  };
}

/** Default owner weights frozen at lock: contributions, or equal weights for a free entry. */
export function ownerWeights(contributions: readonly bigint[]): bigint[] {
  const total = contributions.reduce((a, c) => a + c, 0n);
  return total === 0n ? contributions.map(() => 1n) : [...contributions];
}

// ------------------------------------------------------------------ joint venue positions

export type JointAllocation = {
  reserved: string;
  filledCost: string;
  proceeds: string;
  refundRounding: string;
  proceedsRounding: string;
  owners: { userId: string; reserved: string; refunded: string; used: string; gross: string; net: string }[];
};
/** One jointly held venue position: unused funds refunded pro rata, actual proceeds split by used amount. */
export function allocateJoint(contributions: readonly { userId: string; amount: bigint }[], filledCost: bigint, proceeds: bigint): JointAllocation {
  const reserved = contributions.reduce((a, c) => a + c.amount, 0n);
  if (filledCost < 0n || filledCost > reserved) throw new Error("filled cost out of range");
  const unfilled = reserved - filledCost;
  const refunds = unfilled ? splitFloor(unfilled, contributions.map((c) => c.amount)) : { parts: contributions.map(() => 0n), remainder: 0n };
  const used = contributions.map((c, i) => c.amount - refunds.parts[i]!);
  const usedTotal = used.reduce((a, u) => a + u, 0n);
  const gross = proceeds && usedTotal ? splitFloor(proceeds, used) : { parts: contributions.map(() => 0n), remainder: 0n };
  if (usedTotal !== filledCost + refunds.remainder) throw new Error("joint used amount mismatch");
  return {
    reserved: s(reserved),
    filledCost: s(filledCost),
    proceeds: s(proceeds),
    refundRounding: s(refunds.remainder),
    proceedsRounding: s(gross.remainder),
    owners: contributions.map((c, i) => ({
      userId: c.userId,
      reserved: s(c.amount),
      refunded: s(refunds.parts[i]!),
      used: s(used[i]!),
      gross: s(gross.parts[i]!),
      net: s(gross.parts[i]! - used[i]!),
    })),
  };
}
