// Engineer A: hosts' and operators' view of settlement (docs/OPERATIONS_API.md, sections 3-4).
// - Host queue: what each group pool and parlay needs next, with deadlines only where the chain or
//   the keeper enforces one.
// - Operators: keeper health from the run log, the settlement queue across groups (stream quick
//   bets included), settlement retries and per-network entry pauses, each logged with a note.
// - Alerts: once per keeper state change, to OPS_ALERT_WEBHOOK_URL (Discord or Slack webhook).
import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { z } from "zod";
import {
  ConsumerError,
  hostQueueStates,
  type HostQueue,
  type HostQueueItem,
  type KeeperHealth,
  type NetworkControls,
  type OpsQueueItem,
  type Principal,
  type PublicStats,
  type SettlementRecord,
} from "@vertigo/consumer-contracts";
import type { Database, Tx } from "../db";
import { opsReady } from "../db/ops-migrations";
import { socialAccess } from "../social";
import type { ChainContest, ChainPool, SolanaChain } from "./solana/chain";
import type { SolanaSettlements } from "./settlements";
import { fail, myWallets } from "./util";

type Env = { Variables: { actor: Principal | null } };

export type OpsDeskOptions = {
  operatorIds?: readonly string[];
  disputeTimeoutHours?: number;
  deployment?: KeeperHealth["deployment"];
  /** Keeper schedule (pg_cron), seconds. */
  intervalSeconds?: number;
  alertWebhookUrl?: string;
};

type RunResult = { done?: string[]; failed?: string[] } | null | undefined;
type Failures = KeeperHealth["failures"];

const RPC = /fetch failed|timeout|timed out|429|503|502|ECONN|socket|Too Many|blockhash not found|block height exceeded|getaddrinfo/i;
const PROGRAM = /custom program error|Error Code|Simulation failed|0x1[0-9a-f]{3}\b|InstructionError/i;

/** Splits a drain's failure lines so a provider or RPC outage isn't read as a stopped keeper. */
export function classifyFailures(parts: { keeper?: RunResult; live?: RunResult; resolution?: RunResult }): Failures {
  const f: Failures = { rpc: 0, source: 0, program: 0, other: 0 };
  for (const line of [...(parts.keeper?.failed ?? []), ...(parts.live?.failed ?? [])]) {
    if (RPC.test(line)) f.rpc++;
    else if (PROGRAM.test(line)) f.program++;
    else f.other++;
  }
  for (const line of parts.resolution?.failed ?? []) {
    if (RPC.test(line) && /solana|rpc|blockhash/i.test(line)) f.rpc++;
    else f.source++;
  }
  return f;
}

const when = (d: Date) =>
  d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC", hour12: false }).replace(",", "") + " UTC";

type PoolRow = {
  id: string; group_id: string; group_name: string; title: string; address: string; program_id: string; stream_id: string | null;
  auto_status: "waiting" | "proposed" | "failed" | null; objections: number; last_objection: Date | null;
};
type ParlayRow = {
  id: string; group_id: string; group_name: string; title: string; address: string; program_id: string; legs_hash: string;
  legs_missing: number; objections: number; last_objection: Date | null;
};
type Totals = { due: number; paid: number; amountDue: string; amountPaid: string; rpcTrouble: boolean; oldestUnpaid: Date | null };

export function solanaOpsDesk(deps: {
  chain: SolanaChain;
  network: "devnet" | "localnet";
  settlements: SolanaSettlements;
  relayerStatus: () => Promise<PublicStats["relayer"]>;
  options: OpsDeskOptions;
}) {
  const { chain, network, settlements, options } = deps;
  const interval = options.intervalSeconds ?? 15;
  const lag = 2 * interval;
  const timeoutSecs = (options.disputeTimeoutHours ?? 24) * 3600;
  const isOperator = (a: Principal) => !!options.operatorIds?.includes(a.userId.toLowerCase());
  const requireOperator = (a: Principal) => {
    if (!isOperator(a)) fail("FORBIDDEN", "Only Sledge operators can do this.", { reason: "OPERATOR_ONLY" });
  };

  // ------------------------------------------------------------------ network controls
  let pauseCache: { at: number; paused: boolean } | null = null;
  async function controls(db: Tx): Promise<NetworkControls> {
    const row = (await opsReady(db))
      ? (await db.query<{ entries_paused: boolean; note: string | null; changed_at: Date | null }>(
          "SELECT entries_paused, note, changed_at FROM consumer.network_controls WHERE network=$1",
          [network],
        )).rows[0]
      : undefined;
    return { network, entriesPaused: row?.entries_paused ?? false, note: row?.note ?? null, changedAt: row?.changed_at?.toISOString() ?? null };
  }
  /** Entry routes call this first. Cached for 5 s; receipts, results and payouts never do. */
  async function assertEntriesOpen(db: Tx) {
    if (!pauseCache || Date.now() - pauseCache.at > 5_000) pauseCache = { at: Date.now(), paused: (await controls(db)).entriesPaused };
    if (pauseCache.paused)
      throw new ConsumerError("UNAVAILABLE", `New entries are paused on ${network}. Payouts and refunds continue.`, { reason: "ENTRIES_PAUSED" });
  }

  // ------------------------------------------------------------------ queue items
  async function totals(db: Tx, ids: string[]): Promise<Map<string, Totals>> {
    const out = new Map<string, Totals>();
    if (!ids.length || !(await opsReady(db))) return out;
    const rows = (
      await db.query<{ resource_id: string; due: number; paid: number; amount_due: string; amount_paid: string; rpc_trouble: boolean; oldest_unpaid: Date | null }>(
        `SELECT resource_id, count(*)::int AS due, (count(*) FILTER (WHERE status='paid'))::int AS paid,
           COALESCE(sum(expected),0)::text AS amount_due, COALESCE(sum(paid) FILTER (WHERE status='paid'),0)::text AS amount_paid,
           COALESCE(bool_or(status IN ('retrying','failed') AND last_error ~* 'fetch|timeout|429|503|ECONN'), false) AS rpc_trouble,
           min(created_at) FILTER (WHERE status<>'paid') AS oldest_unpaid
         FROM consumer.settlement_records WHERE resource_id = ANY($1::uuid[]) AND expected>0 GROUP BY resource_id`,
        [ids],
      )
    ).rows;
    for (const r of rows)
      out.set(r.resource_id, { due: r.due, paid: r.paid, amountDue: r.amount_due, amountPaid: r.amount_paid, rpcTrouble: r.rpc_trouble, oldestUnpaid: r.oldest_unpaid });
    return out;
  }

  type Ctx = { now: number; wallets: Set<string>; relayerLow: boolean; totals: Map<string, Totals>; includeOld: boolean };

  function resolverOf(resolver: string, ctx: Ctx): HostQueueItem["resolver"] {
    if (resolver === chain.relayer.toBase58()) return "sledge";
    return ctx.wallets.has(resolver) ? "you" : "other";
  }

  function payoutDelay(id: string, finalizedAt: number, ctx: Ctx): HostQueueItem["delay"] {
    const t = ctx.totals.get(id);
    if (ctx.relayerLow) return { reason: "relayer_low", message: "Payouts are waiting for Sledge to top up the account that pays network fees." };
    if (t?.rpcTrouble) return { reason: "rpc_unavailable", message: "Solana was slow to respond. Payouts are retrying automatically." };
    const since = t?.oldestUnpaid ? t.oldestUnpaid.getTime() / 1000 : finalizedAt;
    if (ctx.now - since > 4 * lag) return { reason: "keeper_behind", message: "Payouts are taking longer than usual. Sledge is catching up automatically." };
    return null;
  }

  type Market = {
    kind: "pool" | "parlay"; id: string; groupId: string; title: string; address: string; deployment: string; rules: string;
    status: ChainPool["status"]; closeAt: number; resolveBy: number; proposedAt: number; objectionSecs: number;
    finalizedAt: number; swept: boolean; paidOut: string; resolver: string; proposed: HostQueueItem["proposed"];
    objections: number; lastObjection: Date | null; auto: PoolRow["auto_status"]; legsMissing: number;
  };

  function item(m: Market, ctx: Ctx): HostQueueItem | null {
    const { now } = ctx;
    const base = {
      kind: m.kind, id: m.id, groupId: m.groupId, title: m.title,
      reference: {
        version: 1 as const, chain: "solana" as const, network, deployment: m.deployment, kind: m.kind, market: m.address, ticket: null,
        collateral: { token: chain.mint.toBase58(), symbol: "USDC", decimals: 6 }, rules: m.rules,
      },
      resolver: resolverOf(m.resolver, ctx),
      objections: m.objections,
      explorerUrl: chain.explorer("address", m.address),
    };
    const iso = (unix: number) => new Date(unix * 1000).toISOString();
    if (m.status === "open") {
      if (now < m.closeAt) return null;
      const behind = now > m.resolveBy + lag;
      const sledge = base.resolver === "sledge";
      return {
        ...base, state: "needs_result", since: iso(m.closeAt), dueAt: iso(m.resolveBy), dueAction: "void_and_refund",
        canPropose: base.resolver === "you" && (m.kind === "pool" || m.legsMissing === 0), proposed: null, payouts: null,
        delay: behind
          ? { reason: "keeper_behind", message: "The result deadline passed. Sledge is voiding it and refunding everyone." }
          : sledge && m.auto === "failed"
            ? { reason: "source_unavailable", message: "The results provider isn't answering. Sledge retries automatically." }
            : sledge
              ? { reason: "waiting_for_source", message: "Waiting for the official result from football-data.org." }
              : null,
      };
    }
    if (m.status === "proposed") {
      const ends = m.proposedAt + m.objectionSecs;
      return {
        ...base, state: "objection_window", since: iso(m.proposedAt), dueAt: iso(ends), dueAction: "finalize",
        canPropose: false, proposed: m.proposed, payouts: null,
        delay: now > ends + lag ? { reason: "keeper_behind", message: "The objection window closed. Sledge is finalizing the result." } : null,
      };
    }
    if (m.status === "disputed") {
      const since = Math.max(m.proposedAt, m.lastObjection ? Math.floor(m.lastObjection.getTime() / 1000) : 0);
      // Only auto-resolved pools have a dispute timeout; everything else waits for an operator.
      const timed = m.kind === "pool" && base.resolver === "sledge" && m.auto !== null;
      const who = `${m.objections || "A"} member${m.objections === 1 || !m.objections ? "" : "s"} objected.`;
      return {
        ...base, state: "disputed", since: iso(since),
        dueAt: timed ? iso(since + timeoutSecs) : null, dueAction: timed ? "proposal_stands" : null,
        canPropose: false, proposed: m.proposed, payouts: null,
        delay: {
          reason: "arbiter_review",
          message: timed
            ? `${who} Sledge reviews it; without a decision by ${when(new Date((since + timeoutSecs) * 1000))}, the official result stands.`
            : `${who} A Sledge operator will review the result.`,
        },
      };
    }
    // Final.
    if (m.swept && !ctx.includeOld && now - m.finalizedAt > 7 * 86400) return null;
    const t = ctx.totals.get(m.id);
    const payouts = t
      ? { due: t.due, paid: t.paid, amountDue: t.amountDue, amountPaid: t.amountPaid }
      : { due: 0, paid: 0, amountDue: "0", amountPaid: m.paidOut };
    return {
      ...base, state: m.swept ? "complete" : "awaiting_payout", since: iso(m.finalizedAt || m.closeAt), dueAt: null, dueAction: null,
      canPropose: false, proposed: m.proposed, payouts, delay: m.swept ? null : payoutDelay(m.id, m.finalizedAt, ctx),
    };
  }

  const POOLS = `SELECT p.id, p.group_id, g.name AS group_name, p.question AS title, p.address, p.program_id, p.stream_id, r.status AS auto_status,
      (SELECT count(*)::int FROM consumer.market_receipts x WHERE x.pool_id=p.id AND x.kind='object') AS objections,
      (SELECT max(x.created_at) FROM consumer.market_receipts x WHERE x.pool_id=p.id AND x.kind='object') AS last_objection
    FROM consumer.market_pools p JOIN consumer.groups g ON g.id=p.group_id LEFT JOIN consumer.market_resolutions r ON r.pool_id=p.id`;
  const PARLAYS = `SELECT p.id, p.group_id, g.name AS group_name, p.title, p.address, p.program_id, p.legs_hash,
      (SELECT count(*)::int FROM consumer.market_parlay_legs l WHERE l.parlay_id=p.id AND l.outcome IS NULL) AS legs_missing,
      (SELECT count(*)::int FROM consumer.market_parlay_receipts x WHERE x.parlay_id=p.id AND x.kind='object') AS objections,
      (SELECT max(x.created_at) FROM consumer.market_parlay_receipts x WHERE x.parlay_id=p.id AND x.kind='object') AS last_objection
    FROM consumer.market_parlays p JOIN consumer.groups g ON g.id=p.group_id`;

  async function markets(pools: PoolRow[], parlays: ParlayRow[]): Promise<(Market & { groupName: string; stream: boolean })[]> {
    const [chainPools, contests] = await Promise.all([
      chunked(pools.map((p) => p.address), (a) => chain.readPools(a)),
      chunked(parlays.map((p) => p.address), (a) => chain.readContests(a)),
    ]);
    const out: (Market & { groupName: string; stream: boolean })[] = [];
    pools.forEach((r, i) => {
      const p = chainPools[i];
      if (!p) return;
      out.push({
        kind: "pool", id: r.id, groupId: r.group_id, groupName: r.group_name, title: r.title, address: r.address, deployment: r.program_id, rules: "pool:v1",
        status: p.status, closeAt: p.closeAt, resolveBy: p.resolveBy, proposedAt: p.proposedAt, objectionSecs: p.objectionSecs,
        finalizedAt: p.finalizedAt, swept: p.swept, paidOut: p.paidOut, resolver: p.resolver,
        proposed: p.proposed === "pending" ? null : p.proposed, objections: r.objections, lastObjection: r.last_objection,
        auto: r.auto_status, legsMissing: 0, stream: !!r.stream_id,
      });
    });
    parlays.forEach((r, i) => {
      const c: ChainContest | null | undefined = contests[i];
      if (!c) return;
      out.push({
        kind: "parlay", id: r.id, groupId: r.group_id, groupName: r.group_name, title: r.title, address: r.address, deployment: r.program_id, rules: `parlay:v1:${r.legs_hash}`,
        status: c.status, closeAt: c.closeAt, resolveBy: c.resolveBy, proposedAt: c.proposedAt, objectionSecs: c.objectionSecs,
        finalizedAt: c.finalizedAt, swept: c.swept, paidOut: c.paidOut, resolver: c.resolver, proposed: null,
        objections: r.objections, lastObjection: r.last_objection, auto: null, legsMissing: r.legs_missing, stream: false,
      });
    });
    return out;
  }

  function sortItems<T extends HostQueueItem>(items: T[]): T[] {
    const order = new Map(hostQueueStates.map((s, i) => [s, i]));
    return items.sort((a, b) => order.get(a.state)! - order.get(b.state)! || Date.parse(a.dueAt ?? a.since) - Date.parse(b.dueAt ?? b.since));
  }

  async function hostQueue(db: Database, actor: Principal, groupId: string): Promise<HostQueue> {
    const [pools, parlays] = await db.transaction(async (tx) => {
      // Owners and hosts only; members get 403.
      await socialAccess.authorize(tx, actor, "market.publish", groupId);
      return Promise.all([
        tx.query<PoolRow>(`${POOLS} WHERE p.group_id=$1 AND p.stream_id IS NULL AND p.cluster=$2 AND p.confirmed_at IS NOT NULL ORDER BY p.created_at DESC LIMIT 100`, [groupId, network]),
        tx.query<ParlayRow>(`${PARLAYS} WHERE p.group_id=$1 AND p.cluster=$2 AND p.confirmed_at IS NOT NULL ORDER BY p.created_at DESC LIMIT 100`, [groupId, network]),
      ]);
    });
    const list = await markets(pools.rows, parlays.rows);
    const [wallets, relayer, sums] = await Promise.all([
      myWallets(db, actor.userId, network),
      deps.relayerStatus().catch(() => null),
      totals(db, list.map((m) => m.id)),
    ]);
    const ctx: Ctx = { now: Math.floor(Date.now() / 1000), wallets, relayerLow: !!relayer?.low, totals: sums, includeOld: false };
    const items = sortItems(list.map((m) => item(m, ctx)).filter((x): x is HostQueueItem => !!x));
    const counts = Object.fromEntries(hostQueueStates.map((s) => [s, items.filter((i) => i.state === s).length])) as HostQueue["counts"];
    return { asOf: new Date().toISOString(), items, counts };
  }

  // ------------------------------------------------------------------ operators
  let opsCache: { at: number; items: OpsQueueItem[] } | null = null;
  /** Every market from the last 30 days, or still unsettled, that needs attention or had failures. */
  async function opsQueue(db: Database): Promise<OpsQueueItem[]> {
    if (opsCache && Date.now() - opsCache.at < 15_000) return opsCache.items;
    const recent = `p.cluster=$1 AND p.confirmed_at IS NOT NULL AND p.created_at > now() - interval '30 days'`;
    const [pools, parlays] = await Promise.all([
      db.query<PoolRow>(`${POOLS} WHERE ${recent} ORDER BY p.created_at DESC LIMIT 300`, [network]),
      db.query<ParlayRow>(`${PARLAYS} WHERE ${recent} ORDER BY p.created_at DESC LIMIT 300`, [network]),
    ]);
    const list = await markets(pools.rows, parlays.rows);
    const ids = list.map((m) => m.id);
    const [relayer, sums, records] = await Promise.all([deps.relayerStatus().catch(() => null), totals(db, ids), settlements.forResources(db, ids)]);
    const ctx: Ctx = { now: Math.floor(Date.now() / 1000), wallets: new Set(), relayerLow: !!relayer?.low, totals: sums, includeOld: false };
    const items: OpsQueueItem[] = [];
    for (const m of list) {
      const base = item(m, ctx);
      if (!base) continue;
      const recs = records.get(m.id) ?? [];
      const open = recs.filter((r) => r.status !== "paid");
      if (base.state === "complete" && !open.length) continue;
      const last = [...open].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).find((r) => r.lastError);
      items.push({
        ...base,
        // Operators see Sledge-resolved markets as "sledge" and everyone else's as "other".
        resolver: base.resolver === "sledge" ? "sledge" : "other",
        canPropose: false,
        groupName: m.stream ? `${m.groupName} · stream` : m.groupName,
        failures: open.reduce((a, r) => a + r.attempts, 0),
        lastError: last?.lastError ?? null,
        settlements: recs,
      });
    }
    opsCache = { at: Date.now(), items: sortItems(items) };
    return opsCache.items;
  }

  async function overdueReceipts(db: Tx) {
    return (
      await db.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM consumer.chain_transactions WHERE network=$1 AND status IN ('prepared','submitted','confirmed') AND prepared_at < now() - interval '5 minutes'",
        [network],
      )
    ).rows[0]!.n;
  }

  /**
   * A run is logged when it ends, with the time it started. Judging freshness by the start would make a
   * slow, healthy run (a payout backlog) look like a stopped keeper, so use the time it finished and allow
   * a run's own length (the function limit is 60 s).
   */
  const staleAfterMs = (3 * interval + 60) * 1000;
  const lastSeen = (r: { started_at: Date; finished_at: Date | null } | undefined) => (r ? (r.finished_at ?? r.started_at) : null);
  async function runStats(db: Tx) {
    const last = (
      await db.query<{ started_at: Date; finished_at: Date | null; duration_ms: number | null }>(
        "SELECT started_at, finished_at, duration_ms FROM consumer.keeper_runs WHERE network=$1 ORDER BY started_at DESC LIMIT 1",
        [network],
      )
    ).rows[0];
    const success = (
      await db.query<{ started_at: Date }>("SELECT started_at FROM consumer.keeper_runs WHERE network=$1 AND ok ORDER BY started_at DESC LIMIT 1", [network])
    ).rows[0];
    const f = (
      await db.query<Failures>(
        `SELECT COALESCE(sum((failures->>'rpc')::int),0)::int AS rpc, COALESCE(sum((failures->>'source')::int),0)::int AS source,
           COALESCE(sum((failures->>'program')::int),0)::int AS program, COALESCE(sum((failures->>'other')::int),0)::int AS other
         FROM consumer.keeper_runs WHERE network=$1 AND started_at > now() - interval '1 hour'`,
        [network],
      )
    ).rows[0]!;
    const retrying = (
      await db.query<{ n: number }>(
        `SELECT ((SELECT count(*) FROM consumer.settlement_records WHERE network=$1 AND status='retrying')
          + (SELECT count(*) FROM consumer.chain_transactions WHERE network=$1 AND status='confirmed'))::int AS n`,
        [network],
      )
    ).rows[0]!.n;
    const payouts = (
      await db.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM consumer.settlement_records WHERE network=$1 AND status<>'paid' AND created_at < now() - interval '5 minutes'",
        [network],
      )
    ).rows[0]!.n;
    return { last, success, failures: f, retrying, payouts };
  }

  /** stopped: no run for 3 intervals. degraded: more than 3 failures in the last hour, overdue work or a low relayer. */
  function stateOf(lastRunAt: Date | null, failures: Failures, overdue: KeeperHealth["overdue"], relayerLow: boolean): KeeperHealth["state"] {
    if (!lastRunAt || Date.now() - lastRunAt.getTime() > staleAfterMs) return "stopped";
    const failed = failures.rpc + failures.source + failures.program + failures.other;
    if (failed > 3 || relayerLow || overdue.proposals + overdue.finalizations + overdue.payouts + overdue.receipts > 0) return "degraded";
    return "healthy";
  }

  async function keeperHealth(db: Database): Promise<KeeperHealth> {
    const [stats, relayer, receipts, queue] = await Promise.all([runStats(db), deps.relayerStatus(), overdueReceipts(db), opsQueue(db)]);
    const behind = (s: HostQueueItem["state"]) => queue.filter((i) => i.state === s && i.delay?.reason === "keeper_behind").length;
    const overdue = {
      proposals: queue.filter((i) => i.state === "needs_result" && i.resolver === "sledge" && i.delay?.reason === "source_unavailable").length,
      finalizations: behind("needs_result") + behind("objection_window"),
      payouts: Math.max(stats.payouts, behind("awaiting_payout")),
      receipts,
    };
    const alert = (await db.query<{ sent_at: Date }>("SELECT sent_at FROM consumer.ops_alerts WHERE network=$1", [network])).rows[0];
    const health: KeeperHealth = {
      deployment: options.deployment ?? { environment: "local", commit: "local" },
      network,
      state: stateOf(lastSeen(stats.last), stats.failures, overdue, relayer.low),
      intervalSeconds: interval,
      lastRunAt: stats.last?.started_at.toISOString() ?? null,
      lastSuccessAt: stats.success?.started_at.toISOString() ?? null,
      lastDurationMs: stats.last?.duration_ms ?? null,
      overdue,
      failures: stats.failures,
      retrying: stats.retrying,
      relayer,
      alerts: { channel: options.alertWebhookUrl ? "team webhook" : "not configured", lastSentAt: alert?.sent_at.toISOString() ?? null },
    };
    // Reading health also catches a stopped keeper, which can't alert about itself.
    await alertOnChange(db, health.state, describe(health)).catch(() => undefined);
    return health;
  }

  const describe = (h: Pick<KeeperHealth, "state" | "failures" | "overdue" | "relayer">) =>
    h.state === "healthy"
      ? "Keeper is healthy again."
      : h.state === "stopped"
        ? "Keeper has not run for over three intervals."
        : `Keeper degraded: failures ${JSON.stringify(h.failures)}, overdue ${JSON.stringify(h.overdue)}${h.relayer.low ? `, relayer low (${h.relayer.sol} SOL)` : ""}.`;

  async function alertOnChange(db: Tx, state: KeeperHealth["state"], detail: string) {
    const prev = (await db.query<{ state: string }>("SELECT state FROM consumer.ops_alerts WHERE network=$1", [network])).rows[0];
    if ((prev?.state ?? "healthy") === state) return false;
    await db.query(
      `INSERT INTO consumer.ops_alerts(network,state,detail,sent_at) VALUES($1,$2,$3,now())
       ON CONFLICT(network) DO UPDATE SET state=EXCLUDED.state, detail=EXCLUDED.detail, sent_at=now()`,
      [network, state, detail],
    );
    const env = options.deployment?.environment ?? "local";
    if (options.alertWebhookUrl)
      await fetch(options.alertWebhookUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        // `content` for Discord, `text` for Slack incoming webhooks; each ignores the other.
        body: JSON.stringify({ content: `[Sledge ${env} · ${network}] ${detail}`, text: `[Sledge ${env} · ${network}] ${detail}` }),
        signal: AbortSignal.timeout(5_000),
      }).catch((e) => console.warn("Ops alert failed", e instanceof Error ? e.message : e));
    else console.warn(`Ops alert (no webhook configured): ${detail}`);
    return true;
  }

  /**
   * Public keeper freshness for /health and the independent heartbeat (.github/workflows/keeper-heartbeat.yml).
   * The keeper can't report its own outage, so something outside it polls this. Times only; no details.
   */
  async function pulse(db: Tx): Promise<{ state: "running" | "stopped"; lastRunAt: string | null; lastSuccessAt: string | null; intervalSeconds: number }> {
    if (!(await opsReady(db))) return { state: "stopped", lastRunAt: null, lastSuccessAt: null, intervalSeconds: interval };
    const { last, success } = await runStats(db);
    const lastRunAt = last?.started_at ?? null;
    const seen = lastSeen(last);
    return {
      state: seen && Date.now() - seen.getTime() <= staleAfterMs ? "running" : "stopped",
      lastRunAt: lastRunAt?.toISOString() ?? null,
      lastSuccessAt: success?.started_at.toISOString() ?? null,
      intervalSeconds: interval,
    };
  }

  /** Called at the end of every drain: log the run and alert on a cheap, database-only health check. */
  async function recordRun(db: Database, run: { startedAt: Date; ok: boolean; error?: string; keeper?: RunResult; live?: RunResult; resolution?: RunResult }) {
    if (!(await opsReady(db))) return;
    const failures = classifyFailures(run);
    const done = (run.keeper?.done?.length ?? 0) + (run.live?.done?.length ?? 0) + (run.resolution?.done?.length ?? 0);
    await db.query(
      `INSERT INTO consumer.keeper_runs(id,network,started_at,finished_at,duration_ms,ok,done,failures,error) VALUES($1,$2,$3,now(),$4,$5,$6,$7::jsonb,$8)`,
      [randomUUID(), network, run.startedAt, Date.now() - run.startedAt.getTime(), run.ok, done, JSON.stringify(failures), run.error?.slice(0, 300) ?? null],
    );
    if (Math.random() < 0.01) await db.query("DELETE FROM consumer.keeper_runs WHERE started_at < now() - interval '3 days'");
    const [stats, receipts, relayer] = await Promise.all([runStats(db), overdueReceipts(db), deps.relayerStatus().catch(() => null)]);
    const overdue = { proposals: 0, finalizations: 0, payouts: stats.payouts, receipts };
    const state = stateOf(stats.last?.started_at ?? null, stats.failures, overdue, !!relayer?.low);
    await alertOnChange(db, state, describe({ state, failures: stats.failures, overdue, relayer: relayer ?? { address: "", sol: 0, low: false } }));
  }

  const controlInput = z.object({ entriesPaused: z.boolean(), note: z.string().trim().max(300).nullable().optional() });
  const retryInput = z.object({ note: z.string().trim().min(3, "Add a note for the retry.").max(300) });

  function mount(app: Hono<Env>, db: Database) {
    const actorOf = (c: { get: (k: "actor") => Principal | null }) => c.get("actor") ?? fail("AUTH_REQUIRED", "Sign in to continue.");
    const operator = (c: { get: (k: "actor") => Principal | null }) => {
      const a = actorOf(c);
      requireOperator(a);
      return a;
    };
    const audit = (tx: Tx, actor: Principal, action: string, target: string, note: string | null) =>
      tx.query("INSERT INTO consumer.ops_audit(id,actor_id,action,target,note) VALUES($1,$2,$3,$4,$5)", [randomUUID(), actor.userId, action, target, note]);

    // Intentionally omit relayer, account identifiers, notes and internal errors.
    app.get("/status", async (c) => {
      c.header("Cache-Control","no-store");
      if (!(await opsReady(db))) return c.json({ok:false},503);
      const [stats,control]=await Promise.all([runStats(db),controls(db)]);
      const last=stats.success?.started_at;
      const late=!last || Date.now()-last.getTime()>staleAfterMs;
      return c.json({ok:true,data:{
        checkedAt:new Date().toISOString(), lastSuccessAt:last?.toISOString()??null,
        entries:control.entriesPaused?"paused":"enabled",
        results:late?"delayed":stats.failures.source?"recent errors":"running",
        payouts:late||stats.payouts?"delayed":stats.failures.program||stats.failures.rpc?"recent errors":"running"
      }});
    });
    app.get("/groups/:groupId/host-queue", async (c) => c.json({ ok: true, data: await hostQueue(db, actorOf(c), c.req.param("groupId")) }));

    app.get("/ops/keeper", async (c) => {
      operator(c);
      return c.json({ ok: true, data: await keeperHealth(db) });
    });
    app.get("/ops/queue", async (c) => {
      operator(c);
      return c.json({ ok: true, data: await opsQueue(db) });
    });
    app.post("/ops/settlements/:id/retry", async (c) => {
      const actor = operator(c);
      const { note } = retryInput.parse(await c.req.json());
      const id = z.string().uuid().parse(c.req.param("id"));
      await audit(db, actor, "settlement.retry", id, note);
      const record: SettlementRecord = await settlements.retry(db, id);
      opsCache = null;
      return c.json({ ok: true, data: record });
    });
    app.get("/ops/networks/:network/controls", async (c) => {
      operator(c);
      if (c.req.param("network") !== network) fail("NOT_FOUND", "This deployment doesn't run that network.");
      return c.json({ ok: true, data: await controls(db) });
    });
    app.post("/ops/networks/:network/controls", async (c) => {
      const actor = operator(c);
      if (c.req.param("network") !== network) fail("NOT_FOUND", "This deployment doesn't run that network.");
      if (!(await opsReady(db))) fail("UNAVAILABLE", "Sledge is being upgraded. Try again in a minute.");
      const input = controlInput.parse(await c.req.json());
      await db.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO consumer.network_controls(network,entries_paused,note,changed_by,changed_at) VALUES($1,$2,$3,$4,now())
           ON CONFLICT(network) DO UPDATE SET entries_paused=EXCLUDED.entries_paused, note=EXCLUDED.note, changed_by=EXCLUDED.changed_by, changed_at=now()`,
          [network, input.entriesPaused, input.note ?? null, actor.userId],
        );
        await audit(tx, actor, input.entriesPaused ? "network.pause" : "network.resume", network, input.note ?? null);
      });
      pauseCache = null;
      return c.json({ ok: true, data: await controls(db) });
    });
  }

  return { mount, assertEntriesOpen, controls, hostQueue, opsQueue, keeperHealth, recordRun, isOperator, pulse };
}
export type SolanaOpsDesk = ReturnType<typeof solanaOpsDesk>;

/** readPools/readContests in chunks of 100 (getMultipleAccounts' limit). */
async function chunked<T>(addresses: string[], read: (a: string[]) => Promise<(T | null)[]>): Promise<(T | null)[]> {
  const out: (T | null)[] = [];
  for (let i = 0; i < addresses.length; i += 100) out.push(...(await read(addresses.slice(i, i + 100))));
  return out;
}
