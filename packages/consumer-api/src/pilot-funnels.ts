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
  const row = activation.rows[0];
  return {
    enabled: true,
    activation: {
      eligible: row?.eligible ?? 0,
      completed: row?.completed ?? 0,
      medianMinutes: row?.median_minutes ?? null,
    },
    funding,
    returnGroups: groups.rows[0] ?? { eligible: 0, completed: 0 },
  };
}
