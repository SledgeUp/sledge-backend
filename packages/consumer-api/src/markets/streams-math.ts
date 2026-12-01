// Engineer A: stream leaderboard and win alerts. Pure: computed from each settled pool's totals
// and outcome plus chain-verified stake receipts, using the program's pari-mutuel rule
// (gross = stake + floor((L − fee) × stake / W), fee on the losing side).
import type { StreamLeader, StreamWin } from "@vertigo/consumer-contracts";

export type StreamPool = {
  id: string;
  question: string;
  /** "settled" pays winners; any refund settlement nets zero; anything else is not final. */
  settlement: string;
  outcome: string;
  yesTotal: string;
  noTotal: string;
  feeBps: number;
};
export type StreamStake = { poolId: string; userId: string; label: string; side: "yes" | "no"; amount: string };

export function standings(pools: StreamPool[], stakes: StreamStake[], top = 5): { leaderboard: StreamLeader[]; wins: StreamWin[] } {
  const net = new Map<string, { label: string; net: bigint; wins: number }>();
  const wins: StreamWin[] = [];
  for (const p of pools) {
    if (p.settlement !== "settled" || (p.outcome !== "yes" && p.outcome !== "no")) continue;
    const win = BigInt(p.outcome === "yes" ? p.yesTotal : p.noTotal);
    const lose = BigInt(p.outcome === "yes" ? p.noTotal : p.yesTotal);
    const fee = (lose * BigInt(p.feeBps)) / 10_000n;
    const perUser = new Map<string, { label: string; win: bigint; lose: bigint }>();
    for (const s of stakes.filter((x) => x.poolId === p.id)) {
      const u = perUser.get(s.userId) ?? { label: s.label, win: 0n, lose: 0n };
      if (s.side === p.outcome) u.win += BigInt(s.amount);
      else u.lose += BigInt(s.amount);
      perUser.set(s.userId, u);
    }
    const winners: { label: string; gross: bigint }[] = [];
    for (const [userId, u] of perUser) {
      const gross = u.win > 0n && win > 0n ? u.win + ((lose - fee) * u.win) / win : 0n;
      const entry = net.get(userId) ?? { label: u.label, net: 0n, wins: 0 };
      entry.net += gross - u.win - u.lose;
      if (u.win > 0n) {
        entry.wins += 1;
        winners.push({ label: u.label, gross });
      }
      net.set(userId, entry);
    }
    winners.sort((a, b) => Number(b.gross - a.gross));
    if (winners.length)
      wins.push({
        id: p.id,
        question: p.question,
        outcome: p.outcome,
        winners: winners.slice(0, 3).map((w) => ({ label: w.label, gross: w.gross.toString() })),
      });
  }
  const leaderboard = [...net.values()]
    .sort((a, b) => Number(b.net - a.net) || b.wins - a.wins)
    .slice(0, top)
    .map((e) => ({ label: e.label, net: e.net.toString(), wins: e.wins }));
  return { leaderboard, wins };
}
