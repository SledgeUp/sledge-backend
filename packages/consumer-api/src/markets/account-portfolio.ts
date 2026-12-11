// Account balances and pending entitlements are derived from confirmed Solana state.
// Receipt records are historical attribution; they are not an off-chain balance ledger.
import { EventParser } from "@anchor-lang/core";
import type {
  ParsedTransactionWithMeta,
  ParsedInstruction,
} from "@solana/web3.js";
import type { Principal } from "@vertigo/consumer-contracts";
import type { Tx } from "../db";
import type { ChainPool, SolanaChain } from "./solana/chain";
import { ownerPayout, maskToPicks, masksToResults, tally } from "./parlay-math";

type Wallet = { id: string; address: string };
const sum = (values: bigint[]) => values.reduce((a, b) => a + b, 0n);
const has = (mask: number, index: number) => (mask & (1 << index)) !== 0;
const uniq = (values: string[]) => [...new Set(values)];
async function linked(db: Tx, actor: Principal, chain: SolanaChain) {
  return (
    await db.query<Wallet>(
      "SELECT id,address FROM consumer.wallet_links WHERE user_id=$1 AND namespace='solana' AND network=$2 AND NOT revoked ORDER BY verified_at",
      [actor.userId, chain.cluster],
    )
  ).rows;
}

export function poolPayout(
  pool: ChainPool,
  side: "yes" | "no",
  stake: bigint,
): bigint | null {
  if (pool.status !== "final") return null;
  if (pool.settlement !== "settled") return stake;
  if (pool.outcome !== side) return 0n;
  const winning = BigInt(side === "yes" ? pool.yesTotal : pool.noTotal),
    losing = BigInt(side === "yes" ? pool.noTotal : pool.yesTotal);
  return winning > 0n
    ? stake +
        ((losing - (losing * BigInt(pool.feeBps)) / 10000n) * stake) / winning
    : 0n;
}
type PickResult = {
  category: string;
  correct: number;
  total: number;
  at: number;
  won: boolean | null;
};
export function performance(results: PickResult[]) {
  const total = results.reduce((n, r) => n + r.total, 0),
    correct = results.reduce((n, r) => n + r.correct, 0);
  const settled = results.filter((r) => r.won !== null);
  const categories = Object.entries(
    results.reduce<Record<string, { correct: number; total: number }>>(
      (acc, r) => {
        const c = (acc[r.category] ??= { correct: 0, total: 0 });
        c.correct += r.correct;
        c.total += r.total;
        return acc;
      },
      Object.create(null),
    ),
  ).map(([name, v]) => ({ name, ...v }));
  let streak = 0;
  for (const r of [...settled].sort((a, b) => b.at - a.at)) {
    if (!r.won) break;
    streak++;
  }
  return {
    correct,
    total,
    wins: settled.filter((r) => r.won).length,
    decisions: settled.length,
    streak,
    categories,
  };
}
export async function accountPortfolio(
  db: Tx,
  actor: Principal,
  chain: SolanaChain,
) {
  const wallets = await linked(db, actor, chain);
  const [poolReceipts, parlayReceipts, openContests] = await Promise.all([
    db.query<{
      address: string;
      wallet: string;
      side: "yes" | "no";
      category: string;
      amount: string;
    }>(
      `SELECT p.address,r.wallet,r.side,p.category,sum(r.amount)::text AS amount
      FROM consumer.market_receipts r JOIN consumer.market_pools p ON p.id=r.pool_id
      WHERE r.user_id=$1 AND p.cluster=$2 AND r.kind='stake' AND r.side IS NOT NULL GROUP BY p.address,r.wallet,r.side,p.category`,
      [actor.userId, chain.cluster],
    ),
    db.query<{ address: string; entry: string; wallet: string }>(
      `SELECT DISTINCT p.address,r.entry,r.wallet FROM consumer.market_parlay_receipts r JOIN consumer.market_parlays p ON p.id=r.parlay_id
      WHERE r.user_id=$1 AND p.cluster=$2 AND r.kind IN ('ticket','fund') AND r.entry IS NOT NULL`,
      [actor.userId, chain.cluster],
    ),
    db.query<{ address: string }>(
      `SELECT p.address FROM consumer.market_parlays p JOIN consumer.memberships m ON m.group_id=p.group_id
      WHERE m.user_id=$1 AND m.active AND p.cluster=$2 AND p.confirmed_at IS NOT NULL AND p.close_at>now() ORDER BY p.close_at LIMIT 50`,
      [actor.userId, chain.cluster],
    ),
  ]);
  const addressSet = new Set(wallets.map((w) => w.address)),
    now = Math.floor(Date.now() / 1000);
  const [balances, positions, knownEntries, openEntries] = await Promise.all([
    Promise.all(
      wallets.map(async (w) => ({
        ...w,
        balance: (await chain.walletBalance(w.address)).toString(),
      })),
    ),
    Promise.all(wallets.map((w) => chain.positionsForWallet(w.address))).then(
      (rows) => rows.flat(),
    ),
    chain.readEntryAccounts(uniq(parlayReceipts.rows.map((r) => r.entry))),
    // Only open group contests (no private groups without membership).
    (async () => {
      const out = [];
      if (addressSet.size)
        for (let i = 0; i < openContests.rows.length; i += 5)
          out.push(
            ...(
              await Promise.all(
                openContests.rows
                  .slice(i, i + 5)
                  .map((r) => chain.readEntries(r.address)),
              )
            ).flat(),
          );
      return out;
    })(),
  ]);
  const entries = [
    ...new Map(
      [...knownEntries, ...openEntries]
        .filter((e) => e !== null)
        .map((e) => [e.address, e]),
    ).values(),
  ].filter(
    (e) =>
      e.members.some((m) => addressSet.has(m)) ||
      parlayReceipts.rows.some((r) => r.entry === e.address),
  );
  const poolAddresses = uniq([
    ...poolReceipts.rows.map((r) => r.address),
    ...positions.map((p) => p.pool),
  ]);
  const contestAddresses = uniq([
    ...entries.map((e) => e.contest),
    ...parlayReceipts.rows.map((r) => r.address),
  ]);
  const [poolList, contests] = await Promise.all([
    chain.readPools(poolAddresses),
    chain.readContests(contestAddresses),
  ]);
  const poolMap = new Map(poolAddresses.map((a, i) => [a, poolList[i]])),
    contestMap = new Map(contestAddresses.map((a, i) => [a, contests[i]]));
  let active = 0n,
    pending = 0n,
    withdrawnWallets = 0,
    unavailable = 0,
    awaitingScoring = 0;
  const results: PickResult[] = [],
    reminders: {
      kind: "matchReminders" | "coownerInvites" | "results" | "payouts";
      text: string;
      link: string;
    }[] = [];
  const shared: {
    entry: string;
    title: string;
    owners: number;
    share: string;
    status: string;
    link: string;
  }[] = [];
  const observed = new Set<string>();
  for (const r of poolReceipts.rows) {
    const p = poolMap.get(r.address);
    if (!p) {
      unavailable++;
      continue;
    }
    if (!addressSet.has(r.wallet)) withdrawnWallets++;
    const id = r.address + ":" + r.side;
    if (
      p.status === "final" &&
      p.outcome !== "pending" &&
      p.outcome !== "void" &&
      !observed.has(id)
    ) {
      observed.add(id);
      results.push({
        category: r.category,
        correct: p.outcome === r.side ? 1 : 0,
        total: 1,
        at: p.finalizedAt,
        won: p.settlement === "settled" ? p.outcome === r.side : null,
      });
    }
  }
  for (const pos of positions) {
    const p = poolMap.get(pos.pool);
    if (!p) {
      unavailable++;
      continue;
    }
    const stake = BigInt(pos.stake),
      pay = poolPayout(p, pos.side, stake);
    if (pay === null) {
      active += stake;
      if (p.closeAt > now && p.closeAt - now < 86400)
        reminders.push({
          kind: "matchReminders",
          text: "Closing soon: " + p.question,
          link: chain.explorer("address", pos.pool),
        });
    } else if (!p.swept && pay > 0n) {
      pending += pay;
      reminders.push({
        kind: "payouts",
        text: "Payout pending: " + p.question,
        link: chain.explorer("address", pos.pool),
      });
    }
  }
  for (const r of poolReceipts.rows) {
    const p = poolMap.get(r.address);
    if (
      p?.status === "final" &&
      p.finalizedAt > now - 7 * 86400 &&
      !reminders.some(
        (a) =>
          a.kind === "results" &&
          a.link === chain.explorer("address", r.address),
      )
    )
      reminders.push({
        kind: "results",
        text: "Result: " + p.question + " · " + p.outcome.toUpperCase(),
        link: chain.explorer("address", r.address),
      });
  }
  for (const e of entries) {
    const c = contestMap.get(e.contest);
    if (!c) {
      unavailable++;
      continue;
    }
    const historical = new Set(
      parlayReceipts.rows
        .filter((r) => r.entry === e.address)
        .map((r) => r.wallet),
    );
    const indices = e.members
      .map((wallet, i) => ({ wallet, i }))
      .filter(({ wallet }) => addressSet.has(wallet) || historical.has(wallet));
    const funded = indices.filter(({ i }) => has(e.fundedMask, i));
    if (c.status === "final" && e.locked && !c.cancelled && funded.length) {
      const t = tally(
        maskToPicks(e.picks, c.nLegs),
        masksToResults(c.resultsYes, c.resultsVoid, c.nLegs),
      );
      if (t.correct + t.misses)
        results.push({
          category: "Parlays",
          correct: t.correct,
          total: t.correct + t.misses,
          at: c.finalizedAt,
          won:
            e.scored && c.scoredEntries === c.lockedEntries && c.winners > 0
              ? e.score === c.maxScore
              : null,
        });
    }
    for (const { wallet, i } of indices) {
      if (!addressSet.has(wallet)) {
        withdrawnWallets++;
        continue;
      }
      const share = BigInt(e.shares[i]!),
        isFunded = has(e.fundedMask, i),
        claimed = has(e.claimedMask, i);
      const pay = ownerPayout(c, e, i);
      if (!isFunded && c.status === "open" && c.closeAt > now)
        reminders.push({
          kind: "coownerInvites",
          text: "Your share is waiting: " + c.title,
          link: chain.explorer("address", e.address),
        });
      if (isFunded && !claimed && !c.swept) {
        if (c.status !== "final") active += share;
        else if (pay === null) {
          active += share;
          awaitingScoring++;
        } else if (pay > 0n) {
          pending += pay;
          reminders.push({
            kind: "payouts",
            text: "Payout pending: " + c.title,
            link: chain.explorer("address", e.address),
          });
        }
      }
    }
    if (
      c.status === "final" &&
      c.finalizedAt > now - 7 * 86400 &&
      funded.length
    )
      reminders.push({
        kind: "results",
        text: "Ticket settled: " + c.title,
        link: chain.explorer("address", e.address),
      });
    if (e.members.length > 1)
      shared.push({
        entry: e.address,
        title: c.title,
        owners: e.members.length,
        share: sum(indices.map(({ i }) => BigInt(e.shares[i]!))).toString(),
        status:
          c.status === "final"
            ? "Settled"
            : e.locked
              ? "Funded"
              : c.closeAt <= now
                ? "Entries closed"
                : "Funding",
        link: chain.explorer("address", e.address),
      });
  }
  return {
    network: chain.cluster,
    wallets: balances,
    available: sum(balances.map((w) => BigInt(w.balance))).toString(),
    active: active.toString(),
    pending: pending.toString(),
    withdrawnWallets,
    unavailable,
    awaitingScoring,
    performance: performance(results),
    shared,
    reminders: [
      ...new Map(reminders.map((r) => [r.kind + r.link, r])).values(),
    ],
  };
}

type Transfer = { kind: string; amount: string };
export function walletTransfers(
  tx: ParsedTransactionWithMeta,
  ata: string,
  mint: string,
): Transfer[] {
  if (!tx.meta || tx.meta.err) return [];
  const list = [
    ...tx.transaction.message.instructions,
    ...(tx.meta.innerInstructions ?? []).flatMap((i) => i.instructions),
  ];
  const accounts = tx.transaction.message.accountKeys;
  const token = (address: string) =>
    [
      ...(tx.meta?.preTokenBalances ?? []),
      ...(tx.meta?.postTokenBalances ?? []),
    ].some(
      (b) =>
        accounts[b.accountIndex]?.pubkey.toBase58() === address &&
        b.mint === mint,
    );
  return list.flatMap((ix) => {
    if (!("parsed" in ix) || ix.program !== "spl-token") return [];
    const { type, info } = (ix as ParsedInstruction).parsed;
    const incoming = info.destination === ata,
      outgoing = info.source === ata;
    if (!incoming && !outgoing) return [];
    if (info.mint ? info.mint !== mint : !token(ata)) return [];
    const raw = info.amount ?? info.tokenAmount?.amount;
    if (typeof raw !== "string" || !/^\d+$/.test(raw) || BigInt(raw) === 0n)
      return [];
    if (incoming && outgoing) return [];
    if (type === "mintTo" || type === "mintToChecked")
      return incoming ? [{ kind: "Test USDC top-up", amount: raw }] : [];
    if (type !== "transfer" && type !== "transferChecked") return [];
    return [
      {
        kind: incoming ? "Received" : "Sent",
        amount: (incoming ? BigInt(raw) : -BigInt(raw)).toString(),
      },
    ];
  });
}
export async function accountTransactions(
  db: Tx,
  actor: Principal,
  chain: SolanaChain,
) {
  const wallets = await linked(db, actor, chain);
  const ticketSignatures = new Set(
    (
      await db.query<{ signature: string }>(
        `SELECT signature FROM consumer.market_parlay_receipts WHERE user_id=$1 AND kind IN ('ticket','fund')`,
        [actor.userId],
      )
    ).rows.map((r) => r.signature),
  );
  const parser = new EventParser(chain.program.programId, chain.program.coder);
  let unavailable = 0;
  const output: {
    id: string;
    wallet: string;
    kind: string;
    amount: string;
    at: number | null;
    link: string;
  }[] = [];
  for (const w of wallets) {
    const ata = chain.tokenAccount(w.address);
    const signatures = await chain.connection.getSignaturesForAddress(
      ata,
      { limit: 25 },
      "confirmed",
    );
    for (let i = 0; i < signatures.length; i += 5) {
      const batch = signatures.slice(i, i + 5),
        txs = await chain.connection.getParsedTransactions(
          batch.map((s) => s.signature),
          { commitment: "confirmed", maxSupportedTransactionVersion: 0 },
        );
      for (let j = 0; j < txs.length; j++) {
        const tx = txs[j],
          sig = batch[j]!;
        if (!tx) {
          unavailable++;
          continue;
        }
        const transfers = walletTransfers(
          tx,
          ata.toBase58(),
          chain.mint.toBase58(),
        );
        if (!transfers.length) continue;
        const events = [...parser.parseLogs(tx.meta?.logMessages ?? [])];
        let incoming = "Received",
          outgoing = ticketSignatures.has(sig.signature)
            ? "Ticket share"
            : "Sent";
        for (const e of events) {
          const d = e.data as any;
          if (e.name === "claimed" && d.owner?.toBase58() === w.address) {
            const p = (await chain.readPools([d.pool.toBase58()]))[0];
            incoming = p
              ? p.settlement === "settled"
                ? "Winnings"
                : "Refund"
              : "Settlement";
          }
          if (e.name === "memberPaid" && d.member?.toBase58() === w.address) {
            const [cs, en] = await Promise.all([
              chain.readContests([d.contest.toBase58()]),
              chain.readEntry(d.entry.toBase58()),
            ]);
            incoming =
              cs[0] && en
                ? cs[0].cancelled || !en.locked
                  ? "Refund"
                  : "Winnings"
                : "Settlement";
          }
          if (e.name === "staked" && d.owner?.toBase58() === w.address)
            outgoing = "Stake";
        }
        transfers.forEach((t, n) =>
          output.push({
            id: sig.signature + ":" + w.id + ":" + n,
            wallet: w.address,
            kind:
              t.kind === "Received"
                ? incoming
                : t.kind === "Sent"
                  ? outgoing
                  : t.kind,
            amount: t.amount,
            at: sig.blockTime ?? null,
            link: chain.explorer("tx", sig.signature),
          }),
        );
      }
    }
  }
  return {
    transactions: output.sort((a, b) => (b.at ?? 0) - (a.at ?? 0)),
    limitPerWallet: 25,
    unavailable,
  };
}
