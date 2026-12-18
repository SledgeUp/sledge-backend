import {opsReady} from "./db/ops-migrations";
import type { PilotFunnels } from "@vertigo/consumer-contracts";
import type { Database } from "./db";
import type { ChainEntry, SolanaChain } from "./markets/solana/chain";
import type { AnalyticsOptions } from "./analytics";

export type PilotChain = Pick<SolanaChain, "cluster" | "programId"> & {
  readEntryAccounts(
    addresses: string[],
  ): Promise<
    (Pick<ChainEntry, "address" | "contest" | "members" | "locked"> | null)[]
  >;
};

const empty = (): PilotFunnels => ({
  enabled: false,
  activation: { eligible: 0, completed: 0, medianMinutes: null },
  funding: null,
  returnGroups: { eligible: 0, completed: 0 },
});

// Compute in the operator read so opting out or leaving the pilot removes attribution immediately.
export async function pilotFunnels(
  db: Database,
  options?: AnalyticsOptions,
  chain?: PilotChain,
): Promise<PilotFunnels> {
  if (!options?.enabled || options.environment !== "testnet") return empty();
  const params = [
    options.environment,
    chain?.cluster ?? "",
    chain?.programId ?? "",
  ];
  const source = `
    WITH cohort AS (
      SELECT p.user_id FROM consumer.pilot_members p JOIN consumer.account_preferences a USING(user_id)
      JOIN consumer.users u ON u.id=p.user_id AND u.status='active'
      WHERE p.cohort='pilot' AND a.analytics_consent
    ), invites AS (
      SELECT f.user_id,f.group_id,min(f.occurred_at) AS accepted_at FROM consumer.analytics_facts f
      JOIN cohort c ON c.user_id=f.user_id
      WHERE f.event='invite_accepted' AND f.environment=$1 AND f.group_id IS NOT NULL
      GROUP BY f.user_id,f.group_id
    ), pool_entries AS (
      SELECT s.user_id,p.group_id,p.room_id,s.created_at FROM consumer.market_receipts s
      JOIN cohort c ON c.user_id=s.user_id JOIN consumer.market_pools p ON p.id=s.pool_id
      WHERE p.cluster=$2 AND p.program_id=$3 AND p.confirmed_at IS NOT NULL
        AND p.stream_id IS NULL AND s.kind='stake' AND s.amount>0
    ), ticket_entries AS (
      SELECT s.user_id,p.group_id,p.address,s.entry,s.kind,s.created_at FROM consumer.market_parlay_receipts s
      JOIN cohort c ON c.user_id=s.user_id JOIN consumer.market_parlays p ON p.id=s.parlay_id
      WHERE p.cluster=$2 AND p.program_id=$3 AND p.confirmed_at IS NOT NULL
        AND s.kind IN ('ticket','fund') AND s.amount>0
    )`;
  const [activation, tickets, groups] = await Promise.all([
    db.query<{
      eligible: number;
      completed: number;
      median_minutes: number | null;
    }>(
      source +
        `
      , entries AS (
        SELECT user_id,group_id,created_at FROM pool_entries UNION ALL SELECT user_id,group_id,created_at FROM ticket_entries
      ), conversions AS (
        SELECT i.user_id,i.group_id,extract(epoch FROM (min(e.created_at)-i.accepted_at))/60 AS minutes
        FROM invites i LEFT JOIN entries e ON e.user_id=i.user_id AND e.group_id=i.group_id AND e.created_at>=i.accepted_at
        GROUP BY i.user_id,i.group_id,i.accepted_at
      )
      SELECT count(*)::int eligible,count(minutes)::int completed,
        round(percentile_cont(0.5) WITHIN GROUP (ORDER BY minutes))::int AS median_minutes FROM conversions`,
      params,
    ),
    chain
      ? db.query<{ entry: string; address: string }>(
          source +
            `
      SELECT DISTINCT entry,address FROM ticket_entries WHERE kind='ticket' AND entry IS NOT NULL`,
          params,
        )
      : { rows: [] },
    db.query<{ eligible: number; completed: number }>(
      source +
        `
      , rounds AS (
        SELECT e.group_id,count(DISTINCT d.room_id)::int AS played
        FROM pool_entries e JOIN consumer.matchdays d ON d.room_id=e.room_id WHERE d.starts_at<=now()
        GROUP BY e.group_id
      ) SELECT count(*)::int eligible,count(*) FILTER(WHERE played>=2)::int completed FROM rounds`,
      params,
    ),
  ]);
  let funding: PilotFunnels["funding"] = null;
  if (chain) {
    try {
      const states = tickets.rows.length
        ? await chain.readEntryAccounts(tickets.rows.map((row) => row.entry))
        : [];
      funding = { eligible: 0, completed: 0, unavailable: 0 };
      tickets.rows.forEach((row, i) => {
        const state = states[i];
        if (
          !state ||
          state.address !== row.entry ||
          state.contest !== row.address
        ) {
          funding!.unavailable++;
          return;
        }
        if (state.members.length < 2) return;
        funding!.eligible++;
        if (state.locked) funding!.completed++;
      });
    } catch {
      /* Pool and invite measurements stay available during RPC errors. */
    }
  }
  const returningPeople = (await db.query<{n:number}>(source + `
    SELECT count(*)::int n FROM (SELECT DISTINCT user_id FROM (
      SELECT e.user_id,e.group_id FROM pool_entries e JOIN consumer.matchdays d ON d.room_id=e.room_id
      WHERE d.starts_at<=now() GROUP BY e.user_id,e.group_id HAVING count(DISTINCT d.room_id)>=2
    ) pairs) people`,params)).rows[0]?.n;
  // Time from first observed entitlement to payment. Historical claims predate discovery.
  const settlements=chain && await opsReady(db) ? (await db.query<NonNullable<PilotFunnels["settlements"]>>(source+`
    SELECT count(*)::int eligible, count(*) FILTER(WHERE s.status='paid' AND s.paid=s.expected)::int completed,
      round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM s.paid_at-s.created_at))
        FILTER(WHERE s.status='paid' AND s.paid=s.expected AND s.paid_at>=s.created_at))::int "medianSeconds"
    FROM consumer.settlement_records s JOIN cohort c ON c.user_id=s.user_id
    WHERE s.network=$2 AND s.deployment=$3 AND s.expected>0 AND (
      (s.resource_kind='pool' AND EXISTS(SELECT 1 FROM consumer.market_pools p WHERE p.id=s.resource_id AND p.stream_id IS NULL AND p.kind='standard'))
      OR s.resource_kind='parlay')`,params)).rows[0]:undefined;
  const row = activation.rows[0];
  return {
    enabled: true, returningPeople, settlements,
    activation: {
      eligible: row?.eligible ?? 0,
      completed: row?.completed ?? 0,
      medianMinutes: row?.median_minutes ?? null,
    },
    funding,
    returnGroups: groups.rows[0] ?? { eligible: 0, completed: 0 },
  };
}
