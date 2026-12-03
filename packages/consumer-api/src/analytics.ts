import { randomUUID } from "node:crypto";
import type {
  AnalyticsEvent,
  AnalyticsSummary,
} from "@vertigo/consumer-contracts";
import type { Tx } from "./db";

export type AnalyticsOptions = {
  enabled: boolean;
  environment: "sandbox" | "testnet";
};
export type AnalyticsFact = {
  userId: string;
  groupId: string | null;
  factKey: string;
  event: AnalyticsEvent;
  provenance: "social" | "authoritative" | "fixture";
  mode: "none" | "native" | "individual" | "joint";
};
const socialEvents = new Set<AnalyticsEvent>([
  "group_created",
  "invite_created",
  "invite_accepted",
  "public_group_joined",
  "draft_created",
  "draft_contributor_invited",
  "draft_revised",
]);
const authoritativeEvents = new Set<AnalyticsEvent>([
  "native_entry_confirmed",
  "contest_entry_locked",
  "parlay_eligible",
  "intent_approved",
  "order_filled",
  "receipt_settled",
  "next_round_published",
]);
// Called inside the transaction that records the genuine domain fact. No client event API.
export async function recordConsumerFact(
  tx: Tx,
  options: AnalyticsOptions | undefined,
  fact: AnalyticsFact,
) {
  if (!options?.enabled || fact.provenance === "fixture") return;
  if (
    fact.provenance === "social" &&
    (!socialEvents.has(fact.event) || fact.mode !== "none")
  )
    return;
  if (
    fact.provenance === "authoritative" &&
    (!authoritativeEvents.has(fact.event) ||
      fact.mode === "none" ||
      options.environment !== "testnet")
  )
    return;
  const p = (
    await tx.query<{ analytics_consent: boolean }>(
      "SELECT analytics_consent FROM consumer.account_preferences WHERE user_id=$1 FOR UPDATE",
      [fact.userId],
    )
  ).rows[0];
  if (!p?.analytics_consent) return;
  const m = (
    await tx.query<{ cohort: string }>(
      "SELECT cohort FROM consumer.pilot_members WHERE user_id=$1 FOR UPDATE",
      [fact.userId],
    )
  ).rows[0];
  if (m?.cohort !== "pilot") return;
  await tx.query(
    `INSERT INTO consumer.analytics_facts(id,user_id,group_id,fact_key,event,provenance,mode,environment)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(user_id,fact_key) DO NOTHING`,
    [
      randomUUID(),
      fact.userId,
      fact.groupId,
      fact.factKey,
      fact.event,
      fact.provenance,
      fact.mode,
      options.environment,
    ],
  );
}
export async function analyticsSummary(
  tx: Tx,
  options?: AnalyticsOptions,
): Promise<AnalyticsSummary> {
  if (!options?.enabled)
    return { enabled: false, enrolled: 0, consented: 0, counts: [] };
  const cohort = (
    await tx.query<{
      enrolled: number;
      consented: number;
    }>(`SELECT count(*)::int AS enrolled,count(*) FILTER(WHERE p.analytics_consent)::int AS consented
    FROM consumer.pilot_members m LEFT JOIN consumer.account_preferences p USING(user_id) WHERE m.cohort='pilot'`)
  ).rows[0]!;
  const counts = (
    await tx.query<AnalyticsSummary["counts"][number]>(
      `SELECT f.event,f.provenance,f.mode,count(*)::int AS events,count(DISTINCT f.user_id)::int AS users
    FROM consumer.analytics_facts f JOIN consumer.pilot_members m USING(user_id) JOIN consumer.account_preferences p USING(user_id)
    WHERE m.cohort='pilot' AND p.analytics_consent AND f.environment=$1 GROUP BY f.event,f.provenance,f.mode ORDER BY f.event,f.mode`,
      [options.environment],
    )
  ).rows;
  return { enabled: true, ...cohort, counts };
}
