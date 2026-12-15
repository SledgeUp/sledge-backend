// Engineer A: the Sledge resolver and arbiter.
// - tick(): pools bound to a rule are resolved from official data once they close. The resolver
//   (the relayer, which is the on-chain resolver of auto pools) proposes with the evidence hash in
//   a memo, optionally alongside a Switchboard oracle quote, and posts the result in chat.
// - Disputes: operators settle them with the arbiter key. An auto pool whose dispute gets no
//   decision in time keeps its evidence-backed result (objecting is free, so a timeout must never
//   turn a loss into a refund); creator pools wait for an operator.
// Runs under a database lease so overlapping drains never double-spend provider quota.
import { randomUUID } from "node:crypto";
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import {
  describeRule,
  resolutionRule,
  type MarketResolution,
  type OpsDispute,
  type ResolutionEvent,
  type ResolutionRule,
} from "@vertigo/consumer-contracts";
import type { Database, Tx } from "../db";
import { postCard } from "../chat";
import { fail } from "../markets/util";
import type {
  ChainContest,
  ChainOutcome,
  ChainPool,
} from "../markets/solana/chain";
import { ProviderError, type FootballData } from "./football-data";
import {
  canonical,
  evaluateMatch,
  evaluateTable,
  firstCheckAt,
  ruleHash,
  sha256,
  type Evaluation,
} from "./rules";

export type ResolverChain = {
  relayer: PublicKey;
  arbiter: PublicKey | null;
  readPools(addresses: string[]): Promise<(ChainPool | null)[]>;
  allPools(): Promise<{ address: string; pool: ChainPool }[]>;
  allContests(): Promise<{ address: string; contest: ChainContest }[]>;
  propose(
    pool: PublicKey,
    resolver: PublicKey,
    outcome: ChainOutcome,
  ): Promise<TransactionInstruction>;
  memo(text: string): TransactionInstruction;
  arbitrate(
    pool: PublicKey,
    outcome: ChainOutcome,
  ): Promise<TransactionInstruction>;
  arbitrateContest(
    contest: PublicKey,
    yes: number,
    voidMask: number,
  ): Promise<TransactionInstruction>;
  send(
    ixs: TransactionInstruction[],
    opts?: { asArbiter?: boolean },
  ): Promise<string>;
  explorer(kind: "tx" | "address", value: string): string;
};
export type OracleAttestation = {
  ixs: TransactionInstruction[];
  feedId: string;
  value: string;
};
export type OracleAttester = (
  rule: ResolutionRule,
  evidence: Record<string, unknown>,
) => Promise<OracleAttestation | null>;

type Resolved = Extract<Evaluation, { outcome: "yes" | "no" | "void" }>;
type DueRow = {
  pool_id: string;
  rule: ResolutionRule;
  rule_hash: string;
  attempts: number;
  address: string;
  group_id: string;
  room_id: string | null;
  stream_id: string | null;
  close_at: Date;
};

const upper = (o: string) => o.toUpperCase();
const reasonLabel: Record<string, string> = {
  "wrong-result": "the result is wrong",
  "wrong-source": "the source is wrong",
  "not-final": "the result isn't final yet",
  "rule-mismatch": "the rule doesn't match the question",
  other: "other",
};

export function resolutionService(deps: {
  chain: ResolverChain;
  provider: FootballData;
  liveGroupId: string;
  oracle?: OracleAttester;
  disputeTimeoutHours?: number;
  operatorIds?: readonly string[];
}) {
  const { chain, provider } = deps;
  const timeoutSecs = (deps.disputeTimeoutHours ?? 24) * 3600;
  const isOperator = (userId: string) =>
    !!deps.operatorIds?.includes(userId.toLowerCase());

  async function lease(db: Database, name: string, seconds: number) {
    const until = new Date(Date.now() + seconds * 1000).toISOString();
    const r = await db.query(
      `INSERT INTO consumer.job_leases(name,until) VALUES($1,$2) ON CONFLICT (name) DO UPDATE SET until=EXCLUDED.until
       WHERE consumer.job_leases.until < now() RETURNING name`,
      [name, until],
    );
    return r.rows.length > 0;
  }

  async function card(
    tx: Tx,
    groupId: string,
    roomId: string | null,
    refId: string,
    body: string,
  ) {
    if (groupId === deps.liveGroupId) return;
    await postCard(tx, {
      groupId,
      roomId,
      kind: "system",
      refId,
      embed: {} as never,
      body: body.slice(0, 500),
    });
  }

  async function event(
    tx: Tx,
    target: { poolId?: string; parlayId?: string },
    e: {
      kind: ResolutionEvent["kind"];
      userId?: string | null;
      outcome?: string | null;
      reason?: string | null;
      note?: string | null;
      signature?: string | null;
    },
  ) {
    const id = randomUUID();
    const inserted = await tx.query(
      `INSERT INTO consumer.resolution_events(id,pool_id,parlay_id,kind,user_id,outcome,reason,note,signature)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (signature) WHERE signature IS NOT NULL DO NOTHING RETURNING id`,
      [
        id,
        target.poolId ?? null,
        target.parlayId ?? null,
        e.kind,
        e.userId ?? null,
        e.outcome ?? null,
        e.reason ?? null,
        e.note ?? null,
        e.signature ?? null,
      ],
    );
    return inserted.rows.length ? id : null;
  }

  /** Bind a pool to a rule (called inside the pool-creation transaction). */
  async function bind(tx: Tx, poolId: string, rule: ResolutionRule) {
    await tx.query(
      `INSERT INTO consumer.market_resolutions(pool_id,rule,rule_hash,provider,next_check_at) VALUES($1,$2::jsonb,$3,'football-data',$4)`,
      [
        poolId,
        JSON.stringify(rule),
        ruleHash(rule),
        firstCheckAt(rule).toISOString(),
      ],
    );
  }

  async function evaluate(
    db: Database,
    rule: ResolutionRule,
  ): Promise<Evaluation> {
    if (rule.type === "table_position")
      return evaluateTable(rule, await provider.standings(db, 60), Date.now());
    return evaluateMatch(rule, await provider.match(db, rule.matchId, 60));
  }

  async function resolveOne(db: Database, row: DueRow): Promise<string | null> {
    const later = async (
      secs: number,
      error: string | null = null,
      failed = false,
    ) => {
      await db.query(
        `UPDATE consumer.market_resolutions SET next_check_at=now() + ($2 || ' seconds')::interval, error=$3,
         attempts=attempts + $4, status=CASE WHEN $5 THEN 'failed' ELSE status END, updated_at=now() WHERE pool_id=$1`,
        [
          row.pool_id,
          String(Math.max(5, Math.round(secs))),
          error,
          failed ? 1 : 0,
          failed,
        ],
      );
      return null;
    };
    const [p] = await chain.readPools([row.address]);
    if (!p) return later(60, "Pool not found on chain yet.");
    if (p.status !== "open") {
      await db.query(
        `UPDATE consumer.market_resolutions SET status='proposed', error=NULL, updated_at=now() WHERE pool_id=$1`,
        [row.pool_id],
      );
      return null;
    }
    if (p.resolver !== chain.relayer.toBase58())
      return later(
        86_400,
        "The Sledge resolver is not this pool's resolver.",
        true,
      );
    // The rule is frozen when the pool is created; never settle on one that has changed since.
    if (ruleHash(row.rule) !== row.rule_hash)
      return later(
        86_400,
        "The stored rule no longer matches its commitment; a Sledge operator must review it.",
        true,
      );
    const now = Math.floor(Date.now() / 1000);
    if (now < p.closeAt) return later(p.closeAt - now + 5);
    let ev: Evaluation;
    try {
      ev = await evaluate(db, row.rule);
    } catch (e) {
      const retry = e instanceof ProviderError ? e.retryInSec : 120;
      return later(
        retry * Math.min(8, 2 ** Math.min(row.attempts, 3)),
        e instanceof Error ? e.message : String(e),
        true,
      );
    }
    if (ev.outcome === "pending") return later(ev.retryInSec, null);
    return propose(db, row, ev);
  }

  async function propose(db: Database, row: DueRow, ev: Resolved) {
    const evidence = { ...ev.evidence, rule: row.rule, outcome: ev.outcome };
    const hash = sha256(canonical(evidence));
    const pool = new PublicKey(row.address);
    let oracle: OracleAttestation | null = null;
    if (deps.oracle && ev.outcome !== "void")
      oracle = await deps.oracle(row.rule, evidence).catch(() => null);
    const ixs = [
      ...(oracle?.ixs ?? []),
      await chain.propose(pool, chain.relayer, ev.outcome),
      chain.memo(`sledge:evidence:sha256:${hash}`),
    ];
    const signature = await chain.send(ixs);
    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE consumer.market_resolutions SET status='proposed', outcome=$2, evidence=$3::jsonb, evidence_hash=$4, source_url=$5,
         fetched_at=$6, oracle=$7::jsonb, proposal_signature=$8, error=NULL, updated_at=now() WHERE pool_id=$1`,
        [
          row.pool_id,
          ev.outcome,
          JSON.stringify(evidence),
          hash,
          String(ev.evidence.endpoint ?? ""),
          String(ev.evidence.readAt ?? new Date().toISOString()),
          oracle
            ? JSON.stringify({
                provider: "switchboard",
                feedId: oracle.feedId,
                value: oracle.value,
                signature,
              })
            : null,
          signature,
        ],
      );
      const id = await event(
        tx,
        { poolId: row.pool_id },
        { kind: "proposed", outcome: ev.outcome, note: ev.summary, signature },
      );
      if (id && !row.stream_id)
        await card(
          tx,
          row.group_id,
          row.room_id,
          id,
          `Sledge resolver proposed ${upper(ev.outcome)}: ${ev.summary} (football-data.org${oracle ? ", attested by Switchboard" : ""}). Friends can object before the window closes.`,
        );
    });
    return `propose ${row.address.slice(0, 8)} ${ev.outcome}`;
  }

  /** Auto pools stuck in a dispute past the timeout keep their evidence-backed proposal. */
  async function disputeTimeouts(db: Database) {
    const done: string[] = [];
    if (!chain.arbiter) return done;
    const rows = (
      await db.query<{
        pool_id: string;
        address: string;
        group_id: string;
        room_id: string | null;
        outcome: "yes" | "no" | "void";
        disputed_at: Date | null;
      }>(
        `SELECT r.pool_id, p.address, p.group_id, p.room_id, r.outcome,
          (SELECT max(e.created_at) FROM consumer.resolution_events e WHERE e.pool_id=r.pool_id AND e.kind='objected') AS disputed_at
         FROM consumer.market_resolutions r JOIN consumer.market_pools p ON p.id=r.pool_id
         WHERE r.status='proposed' AND r.outcome IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM consumer.resolution_events e WHERE e.pool_id=r.pool_id AND e.kind IN ('decided','timeout'))
         LIMIT 20`,
      )
    ).rows;
    if (!rows.length) return done;
    const chainPools = await chain.readPools(rows.map((r) => r.address));
    const now = Math.floor(Date.now() / 1000);
    for (const [i, r] of rows.entries()) {
      const p = chainPools[i];
      if (!p || p.status !== "disputed" || p.proposed === "pending") continue;
      const since = Math.max(
        p.proposedAt,
        r.disputed_at ? Math.floor(r.disputed_at.getTime() / 1000) : 0,
      );
      if (now - since < timeoutSecs) continue;
      const signature = await chain.send(
        [await chain.arbitrate(new PublicKey(r.address), p.proposed)],
        { asArbiter: true },
      );
      await db.transaction(async (tx) => {
        const id = await event(
          tx,
          { poolId: r.pool_id },
          {
            kind: "timeout",
            outcome: p.proposed,
            note: "No arbiter decision in time; the evidence-backed result stands.",
            signature,
          },
        );
        if (id)
          await card(
            tx,
            r.group_id,
            r.room_id,
            id,
            `No arbiter decision within ${Math.round(timeoutSecs / 3600)} h, so the evidence-backed result ${upper(p.proposed)} stands.`,
          );
      });
      done.push(`timeout ${r.address.slice(0, 8)} ${p.proposed}`);
    }
    return done;
  }

  async function tick(db: Database) {
    if (!(await lease(db, "resolver", 25)))
      return { skipped: true, done: [] as string[], failed: [] as string[] };
    const done: string[] = [];
    const failed: string[] = [];
    const due = (
      await db.query<DueRow>(
        `SELECT r.pool_id, r.rule, r.rule_hash, r.attempts, p.address, p.group_id, p.room_id, p.stream_id, p.close_at
         FROM consumer.market_resolutions r JOIN consumer.market_pools p ON p.id=r.pool_id
         WHERE r.status IN ('waiting','failed') AND r.next_check_at <= now() AND r.attempts < 40 AND p.confirmed_at IS NOT NULL
         ORDER BY r.next_check_at LIMIT 3`,
      )
    ).rows;
    for (const row of due) {
      try {
        const r = await resolveOne(db, row);
        if (r) done.push(r);
      } catch (e) {
        failed.push(
          `resolve ${row.address.slice(0, 8)}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`,
        );
        await db.query(
          `UPDATE consumer.market_resolutions SET attempts=attempts+1, status='failed', error=$2, next_check_at=now() + interval '2 minutes', updated_at=now() WHERE pool_id=$1`,
          [
            row.pool_id,
            e instanceof Error ? e.message.slice(0, 300) : String(e),
          ],
        );
      }
    }
    try {
      done.push(...(await disputeTimeouts(db)));
    } catch (e) {
      failed.push(
        `timeouts: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`,
      );
    }
    return { skipped: false, done, failed };
  }

  // ------------------------------------------------------------------ reads
  type ResRow = {
    pool_id: string;
    rule: ResolutionRule;
    status: MarketResolution["status"];
    outcome: MarketResolution["outcome"];
    evidence: Record<string, unknown> | null;
    evidence_hash: string | null;
    source_url: string | null;
    fetched_at: Date | null;
    next_check_at: Date | null;
    oracle: MarketResolution["oracle"];
    proposal_signature: string | null;
    error: string | null;
  };
  const toView = (r: ResRow): MarketResolution => {
    const rule = resolutionRule.parse(r.rule);
    return {
      mode: "auto",
      rule,
      description: describeRule(rule).criteria,
      source: "football-data.org",
      sourceUrl: r.source_url,
      status: r.status,
      outcome: r.outcome,
      evidence: r.evidence,
      evidenceHash: r.evidence_hash,
      fetchedAt: r.fetched_at ? new Date(r.fetched_at).toISOString() : null,
      nextCheckAt: r.next_check_at
        ? new Date(r.next_check_at).toISOString()
        : null,
      proposalSignature: r.proposal_signature,
      oracle: r.oracle,
      error: r.error,
    };
  };
  async function view(db: Tx, poolId: string) {
    const [r, events] = await Promise.all([
      db.query<ResRow>(
        `SELECT * FROM consumer.market_resolutions WHERE pool_id=$1`,
        [poolId],
      ),
      events_(db, { poolId }),
    ]);
    return {
      resolution: r.rows[0] ? toView(r.rows[0]) : null,
      events: events.map(({ userName: _u, ...e }) => e),
    };
  }
  async function events_(db: Tx, t: { poolId?: string; parlayId?: string }) {
    const rows = (
      await db.query<{
        kind: ResolutionEvent["kind"];
        outcome: string | null;
        reason: string | null;
        note: string | null;
        signature: string | null;
        created_at: Date;
        display_name: string | null;
      }>(
        `SELECT e.kind, e.outcome, e.reason, e.note, e.signature, e.created_at, u.display_name FROM consumer.resolution_events e
         LEFT JOIN consumer.users u ON u.id=e.user_id WHERE ${t.poolId ? "e.pool_id" : "e.parlay_id"}=$1 ORDER BY e.created_at`,
        [t.poolId ?? t.parlayId],
      )
    ).rows;
    return rows.map((e) => ({
      kind: e.kind,
      outcome: e.outcome,
      reason: e.reason,
      note: e.note,
      signature: e.signature,
      createdAt: new Date(e.created_at).toISOString(),
      userName: e.display_name,
    }));
  }

  /** A staker objected on-chain; keep their reason and tell the group. */
  async function recordObjection(
    tx: Tx,
    target: {
      poolId?: string;
      parlayId?: string;
      groupId: string;
      roomId: string | null;
    },
    userId: string,
    userName: string,
    reason: string | null,
    signature: string,
  ) {
    const clean = reason
      ? reason.replace(/\s+/g, " ").trim().slice(0, 300)
      : null;
    const id = await event(tx, target, {
      kind: "objected",
      userId,
      reason: clean,
      signature,
    });
    if (!id) return;
    const label = clean
      ? reasonLabel[clean.split(":")[0]!]
        ? reasonLabel[clean.split(":")[0]!] +
          (clean.includes(":")
            ? ` (${clean.slice(clean.indexOf(":") + 1).trim()})`
            : "")
        : clean
      : "no reason given";
    await card(
      tx,
      target.groupId,
      target.roomId,
      id,
      `${userName} objected to the proposed result: ${label}. The Sledge arbiter will decide.`,
    );
  }

  // ------------------------------------------------------------------ operators
  const requireOperator = (userId: string) => {
    if (!isOperator(userId))
      fail("FORBIDDEN", "Platform operator access is required.", {
        reason: "OPERATOR_ONLY",
      });
  };

  async function disputes(db: Database, userId: string): Promise<OpsDispute[]> {
    requireOperator(userId);
    const now = Math.floor(Date.now() / 1000);
    const [pools, contests] = await Promise.all([
      chain.allPools(),
      chain.allContests(),
    ]);
    const wantedPools = pools.filter(
      ({ pool }) =>
        pool.status === "disputed" ||
        (pool.status === "open" &&
          now > pool.closeAt + 3600 &&
          now < pool.resolveBy),
    );
    const wantedContests = contests.filter(
      ({ contest }) => contest.status === "disputed",
    );
    const out: OpsDispute[] = [];
    if (wantedPools.length) {
      const rows = (
        await db.query<{
          id: string;
          address: string;
          group_id: string;
          question: string;
          group_name: string;
          auto: boolean;
        }>(
          `SELECT p.id, p.address, p.group_id, p.question, g.name AS group_name, (r.pool_id IS NOT NULL) AS auto
           FROM consumer.market_pools p JOIN consumer.groups g ON g.id=p.group_id LEFT JOIN consumer.market_resolutions r ON r.pool_id=p.id
           WHERE p.address = ANY($1)`,
          [wantedPools.map((p) => p.address)],
        )
      ).rows;
      const byAddress = new Map(rows.map((r) => [r.address, r]));
      for (const { address, pool } of wantedPools) {
        const row = byAddress.get(address);
        if (!row) continue;
        const v = await view(db, row.id);
        out.push({
          kind: "pool",
          id: row.id,
          address,
          groupId: row.group_id,
          groupName: row.group_name,
          question: row.question,
          state: pool.status === "disputed" ? "disputed" : "stalled",
          proposed: pool.proposed === "pending" ? null : pool.proposed,
          auto: row.auto,
          closeAt: new Date(pool.closeAt * 1000).toISOString(),
          resolveBy: new Date(pool.resolveBy * 1000).toISOString(),
          yesTotal: pool.yesTotal,
          noTotal: pool.noTotal,
          people: pool.yesPeople + pool.noPeople,
          explorerUrl: chain.explorer("address", address),
          resolution: v.resolution,
          events: await events_(db, { poolId: row.id }),
        });
      }
    }
    if (wantedContests.length) {
      const rows = (
        await db.query<{
          id: string;
          address: string;
          group_id: string;
          title: string;
          group_name: string;
        }>(
          `SELECT k.id, k.address, k.group_id, k.title, g.name AS group_name FROM consumer.market_parlays k JOIN consumer.groups g ON g.id=k.group_id WHERE k.address = ANY($1)`,
          [wantedContests.map((c) => c.address)],
        )
      ).rows;
      const byAddress = new Map(rows.map((r) => [r.address, r]));
      for (const { address, contest } of wantedContests) {
        const row = byAddress.get(address);
        if (!row) continue;
        const legs = Array.from({ length: contest.nLegs }, (_, i) =>
          contest.proposedVoid & (1 << i)
            ? "void"
            : contest.proposedYes & (1 << i)
              ? "yes"
              : "no",
        );
        out.push({
          kind: "parlay",
          id: row.id,
          address,
          groupId: row.group_id,
          groupName: row.group_name,
          question: row.title,
          state: "disputed",
          proposed: legs.map((l, i) => `${i + 1}:${l}`).join(" "),
          auto: false,
          closeAt: new Date(contest.closeAt * 1000).toISOString(),
          resolveBy: new Date(contest.resolveBy * 1000).toISOString(),
          yesTotal: contest.entryPot,
          noTotal: "0",
          people: contest.lockedEntries,
          explorerUrl: chain.explorer("address", address),
          resolution: null,
          events: await events_(db, { parlayId: row.id }),
        });
      }
    }
    return out;
  }

  async function arbitratePool(
    db: Database,
    userId: string,
    poolId: string,
    outcome: ChainOutcome,
    note: string,
  ) {
    requireOperator(userId);
    const row =
      (
        await db.query<{
          address: string;
          group_id: string;
          room_id: string | null;
        }>(
          `SELECT address, group_id, room_id FROM consumer.market_pools WHERE id=$1`,
          [poolId],
        )
      ).rows[0] ?? fail("NOT_FOUND", "Pool not found.");
    const [p] = await chain.readPools([row.address]);
    const now = Math.floor(Date.now() / 1000);
    if (
      !p ||
      p.status === "final" ||
      p.status === "proposed" ||
      (p.status === "open" && now < p.closeAt && outcome !== "void")
    )
      fail("CONFLICT", "This pool can't be decided by the arbiter right now.");
    const signature = await chain.send(
      [await chain.arbitrate(new PublicKey(row.address), outcome)],
      { asArbiter: true },
    );
    await db.transaction(async (tx) => {
      const id = await event(
        tx,
        { poolId },
        { kind: "decided", userId, outcome, note, signature },
      );
      if (id)
        await card(
          tx,
          row.group_id,
          row.room_id,
          id,
          `Sledge arbiter decided ${upper(outcome)}: ${note}`,
        );
    });
    return { signature, explorerUrl: chain.explorer("tx", signature) };
  }

  async function arbitrateParlay(
    db: Database,
    userId: string,
    parlayId: string,
    decision: "uphold" | "void",
    note: string,
  ) {
    requireOperator(userId);
    const row =
      (
        await db.query<{ address: string; group_id: string }>(
          `SELECT address, group_id FROM consumer.market_parlays WHERE id=$1`,
          [parlayId],
        )
      ).rows[0] ?? fail("NOT_FOUND", "Parlay not found.");
    const found = (await chain.allContests()).find(
      (x) => x.address === row.address,
    )?.contest;
    const c =
      found && found.status === "disputed"
        ? found
        : fail("CONFLICT", "Only a disputed parlay can be decided.");
    const all = c.nLegs >= 32 ? 0xffffffff : (1 << c.nLegs) - 1;
    const [yes, voidMask] =
      decision === "uphold" ? [c.proposedYes, c.proposedVoid] : [0, all >>> 0];
    const signature = await chain.send(
      [
        await chain.arbitrateContest(
          new PublicKey(row.address),
          yes >>> 0,
          voidMask >>> 0,
        ),
      ],
      { asArbiter: true },
    );
    await db.transaction(async (tx) => {
      const id = await event(
        tx,
        { parlayId },
        { kind: "decided", userId, outcome: decision, note, signature },
      );
      if (id)
        await card(
          tx,
          row.group_id,
          null,
          id,
          `Sledge arbiter ${decision === "uphold" ? "upheld the proposed results" : "voided every leg"}: ${note}`,
        );
    });
    return { signature, explorerUrl: chain.explorer("tx", signature) };
  }

  return {
    bind,
    tick,
    view,
    recordObjection,
    disputes,
    arbitratePool,
    arbitrateParlay,
    isOperator,
  };
}
export type ResolutionService = ReturnType<typeof resolutionService>;
