import { accountDetails, accountReady } from "./account";
import { randomUUID } from "node:crypto";
import {
  ConsumerError,
  type CareCase,
  type CareCaseAction,
  type CareCaseInput,
  type CarePreferencesInput,
  type CareSettings,
  type GroupModerationRecord,
  type Principal,
} from "@vertigo/consumer-contracts";
import type { Database, Tx } from "./db";
import { rate, socialAccess } from "./social";
import { pilotFunnels, type PilotChain } from "./pilot-funnels";
import { analyticsSummary, type AnalyticsOptions } from "./analytics";
const first = async <T extends Record<string, unknown>>(
  tx: Tx,
  sql: string,
  params: unknown[] = [],
) => (await tx.query<T>(sql, params)).rows[0];
function fail(
  code: ConstructorParameters<typeof ConsumerError>[0],
  message: string,
  extra?: ConstructorParameters<typeof ConsumerError>[2],
): never {
  throw new ConsumerError(code, message, extra);
}
export type CareOptions = {
  operatorIds?: readonly string[];
  analytics?: AnalyticsOptions;
};
type Row = {
  id: string;
  owner_id: string;
  group_id: string | null;
  kind: CareCase["kind"];
  category: CareCase["category"];
  target_type: CareCase["targetType"];
  target_id: string | null;
  details: string;
  share_with_host: boolean;
  status: CareCase["status"];
  version: number;
  created_at: string;
  updated_at: string;
};
const open = (r: Row) => r.status === "received" || r.status === "in-review";
const isOperator = (a: Principal, options: CareOptions) =>
  !!options.operatorIds?.includes(a.userId);
const requireOperator = (a: Principal, options: CareOptions) => {
  if (!isOperator(a, options))
    fail("FORBIDDEN", "Platform operator access is required.", { reason: "OPERATOR_ONLY" });
};
async function checkHost(tx: Tx, a: Principal, groupId: string) {
  await socialAccess.authorize(tx, a, "market.publish", groupId);
}
function caseView(
  row: Row,
  scope: "reporter" | "host" | "operator",
  notes: CareCase["notes"],
): CareCase {
  return {
    id: row.id,
    kind: row.kind,
    category: row.category,
    targetType: row.target_type,
    targetId: row.target_id,
    groupId: row.group_id,
    details: row.details,
    shareWithHost: row.share_with_host,
    status: row.status,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(scope === "host" ? {} : { ownerId: row.owner_id }),
    notes,
  };
}
async function views(
  tx: Tx,
  rows: Row[],
  scope: "reporter" | "host" | "operator",
) {
  if (!rows.length) return [];
  const notes = (
    await tx.query<{
      case_id: string;
      status: CareCase["status"];
      note: string;
      by: "reporter" | "host" | "operator";
      createdAt: string;
    }>(
      `SELECT case_id,status,note,actor_scope AS by,created_at AS "createdAt" FROM consumer.care_case_notes WHERE case_id=ANY($1::uuid[]) ORDER BY created_at,id`,
      [rows.map((r) => r.id)],
    )
  ).rows;
  return rows.map((r) =>
    caseView(
      r,
      scope,
      notes.filter((n) => n.case_id === r.id).map(({ case_id: _, ...n }) => n),
    ),
  );
}
async function ownReceipt(tx: Tx, actor: Principal, target: string) {
  const r = await first(
    tx,
    `SELECT id FROM consumer.practice_receipts WHERE id=$1 AND user_id=$2
   UNION ALL SELECT id FROM consumer.parlay_receipts WHERE id=$1 AND user_id=$2
   UNION ALL SELECT id FROM consumer.market_receipts WHERE id=$1 AND user_id=$2
   UNION ALL SELECT id FROM consumer.market_parlay_receipts WHERE id=$1 AND user_id=$2`,
    [target, actor.userId],
  );
  if (!r) fail("NOT_FOUND", "Receipt not found.");
}
async function checkTarget(tx: Tx, actor: Principal, b: CareCaseInput) {
  if (b.targetType === "account") return;
  if (b.targetType === "receipt") {
    await ownReceipt(tx, actor, b.targetId!);
    return;
  }
  if (b.targetType === "group") {
    await socialAccess.authorize(tx, actor, "group.read", b.groupId!);
    return;
  }
  await socialAccess.authorize(tx, actor, "market.commit", b.groupId!);
  if (b.targetType === "member") {
    if (
      !(await first(
        tx,
        "SELECT 1 FROM consumer.memberships WHERE group_id=$1 AND user_id=$2 AND active",
        [b.groupId, b.targetId],
      ))
    )
      fail("NOT_FOUND", "Member not found.");
  } else if (b.targetType === "round") {
    if (
      !(await first(
        tx,
        "SELECT 1 FROM consumer.practice_rounds WHERE group_id=$1 AND id=$2 UNION ALL SELECT 1 FROM consumer.market_pools WHERE group_id=$1 AND id=$2 UNION ALL SELECT 1 FROM consumer.market_parlays WHERE group_id=$1 AND id=$2",
        [b.groupId, b.targetId],
      ))
    )
      fail("NOT_FOUND", "Round not found.");
  } else if (b.targetType === "draft") {
    const d = await first<{ revision: number }>(
      tx,
      "SELECT revision FROM consumer.drafts WHERE group_id=$1 AND id=$2",
      [b.groupId, b.targetId],
    );
    if (!d) fail("NOT_FOUND", "Draft not found.");
    await socialAccess.lockDraft(tx, actor, b.targetId!, d.revision);
  }
}
async function settings(
  tx: Tx,
  a: Principal,
  o: CareOptions,
): Promise<CareSettings> {
  const r = await first<
    Omit<CareSettings, "operator" | "pilotAnalyticsEnabled">
  >(
    tx,
    `SELECT
   COALESCE(p.onboarding_dismissed,false) AS "onboardingDismissed",COALESCE(p.analytics_consent,false) AS "analyticsConsent",
   COALESCE(p.notifications,true) AS notifications,COALESCE(m.cohort,'none') AS cohort,
   EXISTS(SELECT 1 FROM consumer.memberships WHERE user_id=$1 AND active) AS "hasGroup",
   EXISTS(SELECT 1 FROM consumer.invites WHERE created_by=$1) OR EXISTS(SELECT 1 FROM consumer.invite_acceptances WHERE user_id=$1) AS "hasInvite",
   EXISTS(SELECT 1 FROM consumer.drafts WHERE created_by=$1) OR EXISTS(SELECT 1 FROM consumer.draft_collaborators WHERE user_id=$1) OR EXISTS(SELECT 1 FROM consumer.market_parlay_receipts WHERE user_id=$1 AND kind IN ('ticket','fund')) OR EXISTS(SELECT 1 FROM consumer.market_parlays WHERE creator_id=$1 AND confirmed_at IS NOT NULL) AS "hasDraft",
   EXISTS(SELECT 1 FROM consumer.care_cases WHERE owner_id=$1 AND kind='closure' AND status IN ('received','in-review')) AS "closurePending"
   FROM consumer.users u LEFT JOIN consumer.account_preferences p ON p.user_id=u.id LEFT JOIN consumer.pilot_members m ON m.user_id=u.id WHERE u.id=$1`,
    [a.userId],
  );
  if (!r) fail("NOT_FOUND", "Account not found.");
  return {
    ...r,
    operator: isOperator(a, o),
    pilotAnalyticsEnabled: !!o.analytics?.enabled,
  };
}
export function care(db: Database, options: CareOptions = {}) {
  return {
    async settings(a: Principal) {
      return settings(db, a, options);
    },
    async updateSettings(a: Principal, b: CarePreferencesInput) {
      return db.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO consumer.account_preferences(user_id,onboarding_dismissed,analytics_consent,notifications)
        VALUES($1,COALESCE($2,false),COALESCE($3,false),COALESCE($4,true)) ON CONFLICT(user_id) DO UPDATE SET
        onboarding_dismissed=COALESCE($2,consumer.account_preferences.onboarding_dismissed),
        analytics_consent=COALESCE($3,consumer.account_preferences.analytics_consent),
        notifications=COALESCE($4,consumer.account_preferences.notifications)`,
          [
            a.userId,
            b.onboardingDismissed ?? null,
            b.analyticsConsent ?? null,
            b.notifications ?? null,
          ],
        );
        if (b.analyticsConsent === false)
          await tx.query(
            "DELETE FROM consumer.analytics_facts WHERE user_id=$1",
            [a.userId],
          );
        return settings(tx, a, options);
      });
    },
    async cases(a: Principal) {
      return db.transaction(async (tx) =>
        views(
          tx,
          (
            await tx.query<Row>(
              "SELECT * FROM consumer.care_cases WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 100",
              [a.userId],
            )
          ).rows,
          "reporter",
        ),
      );
    },
    async create(a: Principal, b: CareCaseInput) {
      return db.transaction(async (tx) => {
        await checkTarget(tx, a, b);
        // Serialize each principal's own request id and deletion requests.
        await tx.query("SELECT id FROM consumer.users WHERE id=$1 FOR UPDATE", [
          a.userId,
        ]);
        const prior = await first<Row>(
          tx,
          "SELECT * FROM consumer.care_cases WHERE owner_id=$1 AND request_id=$2",
          [a.userId, b.requestId],
        );
        if (prior) return (await views(tx, [prior], "reporter"))[0]!;
        if (b.kind === "closure") {
          const pending = await first<Row>(
            tx,
            "SELECT * FROM consumer.care_cases WHERE owner_id=$1 AND kind='closure' AND status IN ('received','in-review')",
            [a.userId],
          );
          if (pending) return (await views(tx, [pending], "reporter"))[0]!;
        }
        await rate(tx, a, "care-case", 10);
        const row = await first<Row>(
          tx,
          `INSERT INTO consumer.care_cases(id,owner_id,group_id,request_id,kind,category,target_type,target_id,details,share_with_host,status)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'received') RETURNING *`,
          [
            randomUUID(),
            a.userId,
            b.groupId,
            b.requestId,
            b.kind,
            b.category,
            b.targetType,
            b.targetId,
            b.details,
            b.shareWithHost,
          ],
        );
        return caseView(row!, "reporter", []);
      });
    },
    async groupQueue(a: Principal, groupId: string) {
      return db.transaction(async (tx) => {
        await checkHost(tx, a, groupId);
        const rows = (
          await tx.query<Row>(
            "SELECT * FROM consumer.care_cases WHERE group_id=$1 AND kind='report' AND share_with_host ORDER BY created_at DESC LIMIT 100",
            [groupId],
          )
        ).rows;
        const audit = (
          await tx.query<GroupModerationRecord>(
            `SELECT id,actor_id AS "actorId",target_id AS "targetId",action,reason,created_at AS "createdAt"
        FROM consumer.group_moderation_audit WHERE group_id=$1 ORDER BY created_at DESC LIMIT 100`,
            [groupId],
          )
        ).rows;
        return { cases: await views(tx, rows, "host"), audit };
      });
    },
    async operatorPilotFunnels(a: Principal, chain?: PilotChain) {
      requireOperator(a, options);
      return pilotFunnels(db, options.analytics, chain);
    },
    async operatorQueue(a: Principal) {
      requireOperator(a, options);
      return db.transaction(async (tx) => {
        const rows = (
          await tx.query<Row>(
            "SELECT * FROM consumer.care_cases ORDER BY CASE WHEN status IN ('received','in-review') THEN 0 ELSE 1 END,created_at DESC LIMIT 200",
          )
        ).rows;
        return {
          cases: await views(tx, rows, "operator"),
          analytics: await analyticsSummary(tx, options.analytics),
        };
      });
    },
    async change(
      a: Principal,
      id: string,
      b: CareCaseAction,
      scope: "reporter" | "host" | "operator",
    ) {
      if (scope === "operator") requireOperator(a, options);
      return db.transaction(async (tx) => {
        if (scope === "host") {
          const ref = await first<{ group_id: string }>(
            tx,
            "SELECT group_id FROM consumer.care_cases WHERE id=$1 AND kind='report' AND share_with_host",
            [id],
          );
          if (!ref?.group_id) fail("NOT_FOUND", "Shared report not found.");
          await checkHost(tx, a, ref.group_id);
        }
        const row = await first<Row>(
          tx,
          "SELECT * FROM consumer.care_cases WHERE id=$1 FOR UPDATE",
          [id],
        );
        if (
          !row ||
          (scope === "reporter" && row.owner_id !== a.userId) ||
          (scope === "host" && (!row.share_with_host || row.kind !== "report"))
        )
          fail("NOT_FOUND", "Case not found.");
        if (row.version !== b.version)
          fail("CONFLICT", "This case changed. Refresh and try again.");
        if (!open(row)) fail("CONFLICT", "This case is closed.");
        if (scope === "reporter" && b.status !== "cancelled")
          fail("FORBIDDEN", "You can withdraw your own request only.");
        if (scope !== "reporter" && b.status === "cancelled")
          fail("FORBIDDEN", "Only the reporter can withdraw their request.");
        if (row.kind === "closure" && b.status === "resolved")
          fail(
            "CONFLICT",
            "Deletion requires the separate identity and financial retention review. Keep the request in review.",
          );
        if (
          scope === "host" &&
          b.status === "resolved" &&
          row.status !== "in-review"
        )
          fail("CONFLICT", "Review the report before closing it.");
        const updated = await first<Row>(
          tx,
          "UPDATE consumer.care_cases SET status=$2,version=version+1,updated_at=now() WHERE id=$1 RETURNING *",
          [id, b.status],
        );
        await tx.query(
          "INSERT INTO consumer.care_case_notes(id,case_id,actor_id,actor_scope,status,note) VALUES($1,$2,$3,$4,$5,$6)",
          [randomUUID(), id, a.userId, scope, b.status, b.note],
        );
        if (scope !== "reporter")
          await tx.query(
            `INSERT INTO consumer.inbox(id,user_id,group_id,fact_id,message)
        SELECT $1,$2,NULL,$3,'A private support request has been updated.' WHERE NOT EXISTS(SELECT 1 FROM consumer.account_preferences WHERE user_id=$2 AND NOT notifications)
        ON CONFLICT(user_id,fact_id) DO NOTHING`,
            [randomUUID(), row.owner_id, "care:" + id + ":" + updated!.version],
          );
        return (await views(tx, [updated!], scope))[0]!;
      });
    },
    async assign(
      a: Principal,
      userId: string,
      cohort: "pilot" | "internal" | "none",
    ) {
      requireOperator(a, options);
      return db.transaction(async (tx) => {
        if (
          !(await first(tx, "SELECT 1 FROM consumer.users WHERE id=$1", [
            userId,
          ]))
        )
          fail("NOT_FOUND", "Account not found.");
        await tx.query(
          `INSERT INTO consumer.pilot_members(user_id,cohort,changed_by) VALUES($1,$2,$3)
        ON CONFLICT(user_id) DO UPDATE SET cohort=EXCLUDED.cohort,changed_by=EXCLUDED.changed_by,updated_at=now()`,
          [userId, cohort, a.userId],
        );
        if (cohort !== "pilot")
          await tx.query(
            "DELETE FROM consumer.analytics_facts WHERE user_id=$1",
            [userId],
          );
        return { userId, cohort };
      });
    },
    async export(a: Principal) {
      return db.transaction(async (tx) => {
        await rate(tx, a, "care-export", 4);
        const q = async (sql: string) => (await tx.query(sql, [a.userId])).rows;
        // Own records only. Never export login subject, tokens, wallet challenges, other members' choices, or operator audit identities.
        const profile = await first(
          tx,
          'SELECT id,display_name AS "displayName",created_at AS "createdAt" FROM consumer.users WHERE id=$1',
          [a.userId],
        );
        const memberships = await q(
          'SELECT group_id AS "groupId",role,active FROM consumer.memberships WHERE user_id=$1',
        );
        const rooms = await q(
          'SELECT t.team_id AS "teamId" FROM consumer.team_members t WHERE t.user_id=$1',
        );
        const wallets = await q(
          'SELECT namespace,network,address,verified_at AS "verifiedAt",revoked FROM consumer.wallet_links WHERE user_id=$1',
        );
        const invites = await q(
          'SELECT invite_id AS "inviteId" FROM consumer.invite_acceptances WHERE user_id=$1',
        );
        const authoredPicks =
          await q(`SELECT r.draft_id AS "draftId",r.revision, r.created_at AS "createdAt",
        (SELECT jsonb_agg(p) FROM jsonb_array_elements(r.picks) p WHERE p->>'contributorId'=$1::text) AS picks
        FROM consumer.draft_revisions r WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(r.picks) p WHERE p->>'contributorId'=$1::text)`);
        const practiceReceipts = await q(
          "SELECT receipt FROM consumer.practice_receipts WHERE user_id=$1",
        );
        const parlayReceipts = await q(
          `SELECT receipt FROM consumer.parlay_receipts WHERE user_id=$1`,
        );
        const solanaReceipts = await q(
          `SELECT r.id,r.pool_id AS "poolId",p.address,p.group_id AS "groupId",p.cluster,p.program_id AS "programId",p.question,r.wallet,r.kind,r.side,r.amount::text AS amount,r.signature,r.created_at AS "createdAt" FROM consumer.market_receipts r JOIN consumer.market_pools p ON p.id=r.pool_id WHERE r.user_id=$1 ORDER BY r.created_at DESC`,
        );
        const solanaParlayReceipts = await q(
          `SELECT r.id,r.parlay_id AS "parlayId",p.address,p.group_id AS "groupId",p.cluster,p.program_id AS "programId",p.title,r.wallet,r.kind,r.entry,r.amount::text AS amount,r.signature,r.created_at AS "createdAt" FROM consumer.market_parlay_receipts r JOIN consumer.market_parlays p ON p.id=r.parlay_id WHERE r.user_id=$1 ORDER BY r.created_at DESC`,
        );
        const sanitizedParlay = parlayReceipts.map((r) => {
          const receipt = r.receipt as { legs: Record<string, unknown>[] };
          return {
            ...receipt,
            legs: receipt.legs.map(({ contributorId, ...leg }) => ({
              ...leg,
              contributedByMe: contributorId === a.userId,
            })),
          };
        });
        const analytics = await q(
          'SELECT event,provenance,mode,environment,occurred_at AS "occurredAt" FROM consumer.analytics_facts WHERE user_id=$1',
        );
        const chatMessages = await q(
          'SELECT id,group_id AS "groupId",room_id AS "roomId",body,created_at AS "createdAt" FROM consumer.group_messages WHERE user_id=$1 AND deleted_at IS NULL ORDER BY seq',
        );
        const cases = await views(
          tx,
          (
            await tx.query<Row>(
              "SELECT * FROM consumer.care_cases WHERE owner_id=$1 ORDER BY created_at",
              [a.userId],
            )
          ).rows,
          "reporter",
        );
        const prefs = await settings(tx, a, options);
        return {
          schema: "consumer-personal-export-1",
          exportedAt: new Date().toISOString(),
          profile,
          settings: prefs,
          accountDetails: await accountReady(tx) ? await accountDetails(tx,a) : null,
          memberships,
          teamMemberships: rooms,
          wallets,
          inviteAcceptances: invites,
          authoredPicks,
          practiceReceipts: practiceReceipts.map((r) => r.receipt),
          parlayReceipts: sanitizedParlay,
          solanaReceipts,
          solanaParlayReceipts,
          chatMessages,
          analytics,
          cases,
          note: "Consumer records only; future provider and financial export adapters require integration. Authentication-provider account data is managed separately.",
        };
      });
    },
  };
}
