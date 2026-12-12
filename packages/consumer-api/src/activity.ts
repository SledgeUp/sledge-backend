import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { z } from "zod";
import {
  ConsumerError,
  type ActivityFeed,
  type ActivityItem,
  type ActivityTarget,
  type Principal,
  type SentActivityInvite,
} from "@vertigo/consumer-contracts";
import type { Database, Tx } from "./db";
import { matchdayActivity } from "./matchday-participation";
import { recordConsumerFact, type AnalyticsOptions } from "./analytics";
import { join, rate, socialAccess } from "./social";
import type { SolanaChain } from "./markets/solana/chain";

type Env = { Variables: { actor: Principal | null } };
export type ActivityChain = Pick<
  SolanaChain,
  "cluster" | "programId" | "readPools" | "readContests" | "readEntryAccounts"
>;
type Item = Omit<ActivityItem, "readAt">;
type Review = { owners: { userId: string; share: string }[] };
type Slip = {
  id: string;
  group_id: string;
  name: string;
  created_by: string;
  revision_at: Date;
  address: string;
  close_at: Date;
  entry_address: string | null;
  review_number: number;
  review: Review | null;
  approvals: Record<string, string>;
  notice_at: Date | null;
};
const uuid = z.string().uuid();
const nowISO = (date: Date | string) => new Date(date).toISOString();
const fail = (
  code: ConstructorParameters<typeof ConsumerError>[0],
  message: string,
): never => {
  throw new ConsumerError(code, message);
};
const actorOf = (c: { get: (key: "actor") => Principal | null }) =>
  c.get("actor") ?? fail("AUTH_REQUIRED", "Sign in to continue.");
type Preferences = {
  enabled: boolean;
  invites: boolean;
  reminders: boolean;
  matchReminders: boolean;
  results: boolean;
  payouts: boolean;
};
async function migrationPresent(db: Tx, id: string) {
  return (
    (await db.query("SELECT 1 FROM consumer.migrations WHERE id=$1", [id])).rows
      .length > 0
  );
}
async function ready(db: Tx) {
  if (!(await migrationPresent(db, "social_0003_actionable_activity")))
    fail("UNAVAILABLE", "Activity is being enabled.");
}
async function preferences(db: Tx, userId: string): Promise<Preferences> {
  const fallback = {
    enabled: true,
    invites: true,
    reminders: true,
    matchReminders: true,
    results: true,
    payouts: true,
  };
  if (!(await migrationPresent(db, "account_0001_settings"))) return fallback;
  return (
    (
      await db.query<Preferences>(
        `
    SELECT COALESCE(p.notifications,true) AS enabled, COALESCE(s.coowner_invites,true) AS invites,
      COALESCE(s.activity_reminders,true) AS reminders, COALESCE(s.match_reminders,true) AS "matchReminders",COALESCE(s.results,true) AS results,COALESCE(s.payouts,true) AS payouts
    FROM consumer.users u LEFT JOIN consumer.account_preferences p ON p.user_id=u.id
    LEFT JOIN consumer.account_settings s ON s.user_id=u.id WHERE u.id=$1`,
        [userId],
      )
    ).rows[0] ?? fallback
  );
}
const amount = (minor: string) => {
  const value = BigInt(minor);
  const whole = value / 1_000_000n;
  const fraction = (value % 1_000_000n)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
};

async function inbox(
  db: Tx,
  userId: string,
  invites: boolean,
): Promise<{ item: Item; readAt: string | null }[]> {
  const result = await db.query<{
    id: string;
    fact_id: string;
    group_id: string | null;
    message: string;
    created_at: Date;
    read_at: Date | null;
    draft_id: string | null;
    draft_name: string | null;
  }>(
    `
    SELECT i.*,d.id AS draft_id,d.name AS draft_name FROM consumer.inbox i
    LEFT JOIN consumer.drafts d ON i.fact_id='draft:'||d.id::text AND i.group_id=d.group_id
    WHERE i.user_id=$1 AND (i.group_id IS NULL OR EXISTS(SELECT 1 FROM consumer.memberships m WHERE m.group_id=i.group_id AND m.user_id=$1 AND m.active))
      AND (i.fact_id NOT LIKE 'draft:%' OR (d.id IS NOT NULL AND EXISTS(SELECT 1 FROM consumer.draft_collaborators c WHERE c.draft_id=d.id AND c.user_id=$1)))
      AND i.fact_id NOT LIKE 'shared-parlay:%'
    ORDER BY i.created_at DESC LIMIT 100`,
    [userId],
  );
  return result.rows.flatMap((row) => {
    if (row.draft_id && !invites) return [];
    return [
      {
        item: {
          id: "inbox:" + row.id,
          kind: row.draft_id ? "invite" : "update",
          title: row.draft_name ?? row.message,
          detail: row.draft_id ? "You were invited to contribute picks." : null,
          occurredAt: nowISO(row.created_at),
          needsAction: false,
          target: row.group_id
            ? row.draft_id
              ? { kind: "slip", groupId: row.group_id, draftId: row.draft_id }
              : { kind: "group", groupId: row.group_id }
            : null,
        },
        readAt: row.read_at ? nowISO(row.read_at) : null,
      },
    ];
  });
}
async function invitations(db: Tx, userId: string): Promise<Item[]> {
  const rows = (
    await db.query<{
      id: string;
      group_id: string;
      group_name: string;
      sender_name: string;
      state: string;
      created_at: Date;
      expires_at: Date;
      member: boolean;
    }>(
      `
    SELECT i.id,i.group_id,g.name AS group_name,u.display_name AS sender_name,i.state,i.created_at,i.expires_at,
      EXISTS(SELECT 1 FROM consumer.memberships m WHERE m.group_id=i.group_id AND m.user_id=$1 AND m.active) AS member
    FROM consumer.activity_group_invites i JOIN consumer.groups g ON g.id=i.group_id
    JOIN consumer.users u ON u.id=i.sender_id WHERE i.recipient_id=$1
    ORDER BY i.created_at DESC LIMIT 50`,
      [userId],
    )
  ).rows;
  return rows.map((row) => {
    const open =
      row.state === "pending" &&
      !row.member &&
      new Date(row.expires_at).getTime() > Date.now();
    const detail = open
      ? `${row.sender_name} invited you to join.`
      : row.member
        ? "You're a group member."
        : row.state === "declined"
          ? "Invitation declined."
          : row.state === "revoked"
            ? "Invitation revoked."
            : row.state === "accepted"
              ? "Group access ended."
              : "Invitation expired.";
    return {
      id: "invite:" + row.id,
      kind: "invite",
      title: row.group_name,
      detail,
      occurredAt: nowISO(row.created_at),
      needsAction: open,
      target: open
        ? { kind: "invite", inviteId: row.id }
        : row.member
          ? { kind: "group", groupId: row.group_id }
          : null,
    };
  });
}
async function groupSlips(db: Tx, userId: string): Promise<Slip[]> {
  if (!(await migrationPresent(db, "markets_0004_shared_parlay_workspace")))
    return [];
  return (
    await db.query<Slip>(
      `
    SELECT d.id,d.group_id,d.name,d.created_by,rev.created_at AS revision_at,p.address,p.close_at,
           w.entry_address,w.review_number,w.review,w.approvals,
           (SELECT min(i.created_at) FROM consumer.inbox i WHERE i.user_id=$1 AND i.group_id=d.group_id
             AND i.fact_id='shared-parlay:'||d.id::text||':'||w.review_number::text) AS notice_at
    FROM consumer.shared_parlay_workspaces w JOIN consumer.drafts d ON d.id=w.draft_id
    JOIN consumer.draft_revisions rev ON rev.draft_id=d.id AND rev.revision=d.revision
    JOIN consumer.market_parlays p ON p.id=w.parlay_id AND p.group_id=d.group_id
    JOIN consumer.memberships m ON m.group_id=d.group_id AND m.user_id=$1 AND m.active
    WHERE w.review IS NOT NULL AND p.close_at>now()-interval '7 days'
      AND (d.created_by=$1 OR EXISTS(SELECT 1 FROM consumer.draft_collaborators c WHERE c.draft_id=d.id AND c.user_id=$1))
    ORDER BY p.close_at DESC LIMIT 30`,
      [userId],
    )
  ).rows;
}
async function slipUpdates(
  slips: Slip[],
  userId: string,
  chain?: ActivityChain,
) {
  const items: Item[] = [];
  let partial = false;
  const addresses = [
    ...new Set(
      slips.flatMap((s) => (s.entry_address ? [s.entry_address] : [])),
    ),
  ];
  let entries: Awaited<ReturnType<ActivityChain["readEntryAccounts"]>> = [];
  if (addresses.length && chain) {
    try {
      entries = await chain.readEntryAccounts(addresses);
    } catch {
      partial = true;
    }
  }
  for (const s of slips) {
    const index = s.review?.owners.findIndex((o) => o.userId === userId) ?? -1;
    if (index < 0) continue;
    const open = new Date(s.close_at).getTime() > Date.now();
    const target: ActivityTarget = {
      kind: "slip",
      groupId: s.group_id,
      draftId: s.id,
    };
    const base = {
      title: s.name,
      occurredAt: nowISO(s.notice_at ?? s.revision_at),
      target,
    };
    const approved = !!s.approvals[userId];
    items.push({
      ...base,
      id: `approval:${s.id}:${s.review_number}`,
      kind: "approval",
      needsAction: open && !approved && !s.entry_address,
      detail: approved
        ? "You've approved this review."
        : open && !s.entry_address
          ? "Review the picks and your share."
          : "This review is closed.",
    });
    if (!s.review?.owners.every((o) => s.approvals[o.userId])) continue;
    const entry = s.entry_address
      ? entries[addresses.indexOf(s.entry_address)]
      : null;
    if (
      entry &&
      (entry.contest !== s.address ||
        entry.members[index] !== s.approvals[userId])
    )
      continue;
    const funded = !!entry && !!(entry.fundedMask & (1 << index));
    if (!funded && !open) continue;
    if (!funded && index !== 0 && (!entry || !(entry.fundedMask & 1))) continue;
    if (!funded && s.entry_address && !entry && partial) continue;
    const share = amount(s.review.owners[index]!.share) + " test USDC";
    items.push({
      ...base,
      id: `funding:${s.id}:${s.review_number}`,
      kind: "funding",
      needsAction: !funded && open,
      detail: funded
        ? `Your ${share} share is funded.`
        : index === 0
          ? `Everyone approved. Fund your ${share} share first.`
          : `The creator funded the ticket. Your ${share} share is due.`,
    });
  }
  return { items, partial };
}
type ResultCandidate = {
  id: string;
  kind: "pool" | "parlay";
  address: string;
  title: string;
  member: boolean;
};
async function results(
  db: Tx,
  userId: string,
  chain: ActivityChain,
): Promise<Item[]> {
  const candidates = (
    await db.query<ResultCandidate>(
      `
    SELECT * FROM (
      SELECT p.id,'pool' AS kind,p.address,p.question AS title,
        EXISTS(SELECT 1 FROM consumer.memberships m WHERE m.group_id=p.group_id AND m.user_id=$1 AND m.active) AS member
      FROM consumer.market_pools p WHERE p.cluster=$2 AND p.program_id=$3 AND p.close_at<=now()
        AND p.close_at>now()-interval '30 days' AND EXISTS(SELECT 1 FROM consumer.market_receipts r WHERE r.pool_id=p.id AND r.user_id=$1 AND r.kind='stake')
      ORDER BY p.close_at DESC LIMIT 25
    ) pools
    UNION ALL
    SELECT * FROM (
      SELECT p.id,'parlay' AS kind,p.address,p.title,
        EXISTS(SELECT 1 FROM consumer.memberships m WHERE m.group_id=p.group_id AND m.user_id=$1 AND m.active) AS member
      FROM consumer.market_parlays p WHERE p.cluster=$2 AND p.program_id=$3 AND p.close_at<=now()
        AND p.close_at>now()-interval '30 days' AND EXISTS(SELECT 1 FROM consumer.market_parlay_receipts r WHERE r.parlay_id=p.id AND r.user_id=$1 AND r.kind IN ('ticket','fund'))
      ORDER BY p.close_at DESC LIMIT 25
    ) parlays`,
      [userId, chain.cluster, chain.programId],
    )
  ).rows;
  const pools = candidates.filter((r) => r.kind === "pool"),
    parlays = candidates.filter((r) => r.kind === "parlay");
  const [poolStates, parlayStates] = await Promise.all([
    pools.length ? chain.readPools(pools.map((r) => r.address)) : [],
    parlays.length ? chain.readContests(parlays.map((r) => r.address)) : [],
  ]);
  const item = (p: ResultCandidate, at: number, detail: string): Item => ({
    id: `result:${p.kind}:${p.id}`,
    kind: "result",
    title: p.title,
    detail,
    occurredAt: new Date(at * 1000).toISOString(),
    needsAction: false,
    target: p.member
      ? { kind: p.kind, address: p.address }
      : { kind: "market", address: p.address, network: chain.cluster },
  });
  return [
    ...pools.flatMap((p, i) => {
      const s = poolStates[i];
      if (s?.status !== "final" || s.outcome === "pending") return [];
      return [
        item(
          p,
          s.finalizedAt,
          s.outcome === "void"
            ? "Pool voided."
            : `Final result: ${s.outcome.toUpperCase()}.`,
        ),
      ];
    }),
    ...parlays.flatMap((p, i) => {
      const s = parlayStates[i];
      if (s?.status !== "final") return [];
      return [
        item(
          p,
          s.finalizedAt,
          s.cancelled ? "Parlay cancelled." : "Parlay results are final.",
        ),
      ];
    }),
  ];
}
/**
 * Payout and refund notices from the Operations ledger. `paid_at` is the claim's block time, so a
 * payout the reconciler imported from chain history keeps its real date. One whose claim landed
 * before the ledger went live on this database (ops_0001 applied) is history: it is listed
 * already read, so a backfill never raises unread notices.
 */
async function payouts(db: Tx, userId: string): Promise<{ item: Item; readAt: string | null }[]> {
  if (!(await migrationPresent(db, "ops_0001_chain_transactions"))) return [];
  const rows = (
    await db.query<{
      id: string;
      title: string;
      kind: "payout" | "refund";
      status: string;
      paid: string | null;
      expected: string;
      signature: string | null;
      network: "devnet" | "localnet";
      at: Date;
      historical: boolean;
    }>(
      `
    SELECT s.id,COALESCE(p.question,l.title,'Your prediction') AS title,s.kind,s.status,s.paid::text,s.expected::text,
      s.signature,s.network,COALESCE(s.paid_at,s.created_at) AS at,
      COALESCE(s.paid_at < (SELECT m.applied_at FROM consumer.migrations m WHERE m.id='ops_0001_chain_transactions'),false) AS historical
    FROM consumer.settlement_records s
    LEFT JOIN consumer.market_pools p ON s.resource_kind='pool' AND p.id=s.resource_id
    LEFT JOIN consumer.market_parlays l ON s.resource_kind='parlay' AND l.id=s.resource_id
    WHERE s.network IN ('devnet','localnet') AND (s.user_id=$1 OR (s.user_id IS NULL AND EXISTS(
       SELECT 1 FROM consumer.wallet_links w WHERE w.user_id=$1 AND w.namespace='solana' AND w.network=s.network AND w.address=s.recipient)))
      AND s.expected>0
    ORDER BY COALESCE(s.paid_at,s.created_at) DESC LIMIT 70`,
      [userId],
    )
  ).rows;
  return rows.map((row) => {
    const confirmed =
      row.status === "paid" && row.paid !== null && !!row.signature;
    const label = row.kind === "refund" ? "Refund" : "Payout";
    const item: Item = {
      id: `payout:${row.id}:${confirmed ? "paid" : "pending"}`,
      kind: "payout",
      title: row.title,
      detail: confirmed
        ? `${label} confirmed: ${amount(row.paid!)} test USDC.`
        : row.status === "due"
          ? label + " is pending."
          : label + " is being checked.",
      occurredAt: nowISO(row.at),
      needsAction: false,
      target: confirmed
        ? { kind: "receipt", signature: row.signature!, network: row.network }
        : { kind: "predictions" },
    };
    return { item, readAt: confirmed && row.historical ? item.occurredAt : null };
  });
}
export async function readActivity(
  db: Database,
  actor: Principal,
  chain?: ActivityChain,
): Promise<ActivityFeed> {
  const userId = actor.userId;
  const prefs = await preferences(db, userId);
  const [old, groupInvites, slips, payments] = await Promise.all([
    inbox(db, userId, prefs.invites),
    // Addressed invitations remain available to respond to when the notification badge is off.
    invitations(db, userId),
    prefs.invites || prefs.reminders ? groupSlips(db, userId) : [],
    prefs.payouts ? payouts(db, userId) : [],
  ]);
  const [review, outcomes, reminders] = await Promise.allSettled([
    slipUpdates(slips, userId, chain),
    chain && prefs.results ? results(db, userId, chain) : [],
    prefs.enabled && prefs.matchReminders ? matchdayActivity(db, userId, chain) : { items: [], partial: false },
  ]);
  const readLegacy = new Map(
    [...old, ...payments].map((x) => [x.item.id, x.readAt]),
  );
  const rows = [
    ...groupInvites,
    ...old.map((x) => x.item),
    ...payments.map((x) => x.item),
    ...(review.status === "fulfilled"
      ? review.value.items.filter((i) =>
          i.kind === "approval" ? prefs.invites : prefs.reminders,
        )
      : []),
    ...(outcomes.status === "fulfilled" ? outcomes.value : []),
    ...(reminders.status === "fulfilled" ? reminders.value.items : []),
  ];
  rows.sort(
    (a, b) =>
      Number(b.needsAction) - Number(a.needsAction) ||
      b.occurredAt.localeCompare(a.occurredAt) ||
      a.id.localeCompare(b.id),
  );
  const items = rows.slice(0, 120);
  const read = items.length
    ? (
        await db.query<{ item_key: string; read_at: Date }>(
          "SELECT item_key,read_at FROM consumer.activity_reads WHERE user_id=$1 AND item_key=ANY($2::text[])",
          [userId, items.map((i) => i.id)],
        )
      ).rows
    : [];
  const marks = new Map(read.map((r) => [r.item_key, nowISO(r.read_at)]));
  return {
    items: items.map((i) => ({
      ...i,
      readAt:
        marks.get(i.id) ??
        readLegacy.get(i.id) ??
        (!prefs.enabled ? i.occurredAt : null),
    })),
    partial:
      review.status === "rejected" ||
      review.value.partial ||
      outcomes.status === "rejected" ||
      reminders.status === "rejected" || reminders.value.partial,
  };
}

const inviteDraft = z
  .object({
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_]{3,24}$/),
    hours: z.number().int().min(1).max(168).default(24),
  })
  .strict();
const readIds = z
  .object({
    ids: z
      .array(z.string().regex(/^[a-z0-9:-]{1,100}$/))
      .min(1)
      .max(120),
  })
  .strict();
const parseId = (value: string | undefined) => uuid.parse(value);

export function mountActivity(
  app: Hono<Env>,
  db: Database,
  chain?: ActivityChain,
  analytics?: AnalyticsOptions,
) {
  app.get("/activity", async (c) => {
    const actor = actorOf(c);
    await ready(db);
    return c.json({ ok: true, data: await readActivity(db, actor, chain) });
  });
  app.post("/activity/read", async (c) => {
    const actor = actorOf(c);
    const { ids } = readIds.parse(await c.req.json());
    await ready(db);
    const readAt = await db.transaction(async (tx) => {
      await rate(tx, actor, "activity-read", 180);
      const result = await tx.query<{ read_at: Date }>(
        `
        WITH stamp AS (SELECT now() AS at), marked AS (
          INSERT INTO consumer.activity_reads(user_id,item_key,read_at)
          SELECT $1,key,stamp.at FROM unnest($2::text[]) AS key CROSS JOIN stamp
          ON CONFLICT (user_id,item_key) DO NOTHING
        ) SELECT at AS read_at FROM stamp`,
        [actor.userId, [...new Set(ids)]],
      );
      return nowISO(result.rows[0]!.read_at);
    });
    return c.json({ ok: true, data: { readAt } });
  });
  app.get("/groups/:id/activity-invites", async (c) => {
    const actor = actorOf(c),
      groupId = parseId(c.req.param("id"));
    const rows = await db.transaction(async (tx) => {
      await socialAccess.authorize(tx, actor, "market.publish", groupId);
      await ready(tx);
      return (
        await tx.query<SentActivityInvite>(
          `
        SELECT i.id,COALESCE(s.username,u.display_name) AS username,i.expires_at AS "expiresAt",
          CASE WHEN i.state='pending' AND i.expires_at<=now() THEN 'expired' ELSE i.state END AS status
        FROM consumer.activity_group_invites i JOIN consumer.users u ON u.id=i.recipient_id
        LEFT JOIN consumer.account_settings s ON s.user_id=u.id
        WHERE i.group_id=$1 ORDER BY i.created_at DESC LIMIT 50`,
          [groupId],
        )
      ).rows;
    });
    return c.json({ ok: true, data: rows });
  });
  app.post("/groups/:id/activity-invites", async (c) => {
    const actor = actorOf(c),
      groupId = parseId(c.req.param("id")),
      input = inviteDraft.parse(await c.req.json());
    const data = await db.transaction(async (tx) => {
      await socialAccess.authorize(tx, actor, "market.publish", groupId);
      await ready(tx);
      await rate(tx, actor, "addressed-invite", 20);
      const recipient = (
        await tx.query<{ id: string }>(
          `
        SELECT u.id FROM consumer.account_settings s JOIN consumer.users u ON u.id=s.user_id
        WHERE s.username=$1 AND u.status='active'`,
          [input.username],
        )
      ).rows[0];
      if (!recipient)
        return fail("NOT_FOUND", "No active Sledge account has that username.");
      if (
        (
          await tx.query(
            "SELECT 1 FROM consumer.memberships WHERE group_id=$1 AND user_id=$2 AND active",
            [groupId, recipient.id],
          )
        ).rows.length
      )
        fail("CONFLICT", "This person is already in the group.");
      const current = (
        await tx.query<{ id: string }>(
          `
        SELECT id FROM consumer.activity_group_invites
        WHERE group_id=$1 AND recipient_id=$2 AND state='pending' AND expires_at>now()`,
          [groupId, recipient.id],
        )
      ).rows[0];
      if (current) return { id: current.id };
      const id = randomUUID();
      await tx.query(
        `
        INSERT INTO consumer.activity_group_invites(id,group_id,recipient_id,sender_id,expires_at)
        VALUES($1,$2,$3,$4,now()+$5::integer*interval '1 hour')
        ON CONFLICT(group_id,recipient_id) DO UPDATE SET id=EXCLUDED.id,sender_id=EXCLUDED.sender_id,
          expires_at=EXCLUDED.expires_at,created_at=now(),state='pending'`,
        [id, groupId, recipient.id, actor.userId, input.hours],
      );
      return { id };
    });
    return c.json({ ok: true, data }, 201);
  });
  app.post("/groups/:id/activity-invites/:inviteId/revoke", async (c) => {
    const actor = actorOf(c),
      groupId = parseId(c.req.param("id")),
      id = parseId(c.req.param("inviteId"));
    await db.transaction(async (tx) => {
      await socialAccess.authorize(tx, actor, "market.publish", groupId);
      await ready(tx);
      const row = await tx.query(
        "UPDATE consumer.activity_group_invites SET state='revoked' WHERE group_id=$1 AND id=$2 AND state IN ('pending','revoked') RETURNING id",
        [groupId, id],
      );
      if (!row.rows.length) fail("NOT_FOUND", "Pending invitation not found.");
    });
    return c.json({ ok: true, data: { id } });
  });
  app.post("/activity/invites/:id/respond", async (c) => {
    const actor = actorOf(c),
      id = parseId(c.req.param("id"));
    const { accept } = z
      .object({ accept: z.boolean() })
      .strict()
      .parse(await c.req.json());
    const data = await db.transaction(async (tx) => {
      await ready(tx);
      await rate(tx, actor, "addressed-invite-response", 40);
      const ref = (
        await tx.query<{ group_id: string }>(
          "SELECT group_id FROM consumer.activity_group_invites WHERE id=$1 AND recipient_id=$2",
          [id, actor.userId],
        )
      ).rows[0];
      if (!ref) return fail("NOT_FOUND", "Invitation not found.");
      // Use the same parent lock as bearer invites and membership changes.
      await tx.query("SELECT id FROM consumer.groups WHERE id=$1 FOR UPDATE", [
        ref.group_id,
      ]);
      const row = (
        await tx.query<{ state: string; valid: boolean }>(
          `
        SELECT state,expires_at>now() AS valid FROM consumer.activity_group_invites
        WHERE id=$1 AND recipient_id=$2 FOR UPDATE`,
          [id, actor.userId],
        )
      ).rows[0];
      if (!row) return fail("NOT_FOUND", "Invitation not found.");
      if (row.state === "accepted" && accept) {
        await socialAccess.authorize(tx, actor, "market.commit", ref.group_id);
        return { groupId: ref.group_id };
      }
      if (row.state === "declined" && !accept) return { groupId: null };
      if (row.state !== "pending" || !row.valid)
        return fail("EXPIRED", "This invitation expired or was revoked.");
      if (accept) {
        await join(tx, ref.group_id, actor.userId);
        await recordConsumerFact(tx, analytics, {
          userId: actor.userId, groupId: ref.group_id, event: "invite_accepted",
          factKey: "activity-invite:" + id, provenance: "social", mode: "none",
        });
      }
      await tx.query(
        "UPDATE consumer.activity_group_invites SET state=$2 WHERE id=$1",
        [id, accept ? "accepted" : "declined"],
      );
      return { groupId: accept ? ref.group_id : null };
    });
    return c.json({ ok: true, data });
  });
}
