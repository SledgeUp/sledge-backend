import { randomBytes } from "node:crypto";
import { ConsumerError, type Principal } from "@vertigo/consumer-contracts";
import { z } from "zod";
import { Transaction } from "@solana/web3.js";
import type { Database, Tx } from "./db";
import { opsReady } from "./db/ops-migrations";

export const accountMigration = "account_0001_settings";
const fail = (
  code: ConstructorParameters<typeof ConsumerError>[0],
  message: string,
  extra?: ConstructorParameters<typeof ConsumerError>[2],
): never => {
  throw new ConsumerError(code, message, extra);
};
export async function accountReady(db: Tx) {
  return !!(
    await db.query("SELECT 1 FROM consumer.migrations WHERE id=$1", [
      accountMigration,
    ])
  ).rows.length;
}
async function requireAccount(db: Tx) {
  if (!(await accountReady(db)))
    fail(
      "UNAVAILABLE",
      "Account upgrades are being activated. Please try again shortly.",
    );
}

const avatar = z
  .string()
  .max(35_000)
  .refine((value) => {
    const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(value);
    if (!match?.[1]) return false;
    const data = Buffer.from(match[1], "base64");
    return (
      data.length > 4 &&
      data[0] === 0xff &&
      data[1] === 0xd8 &&
      data.at(-2) === 0xff &&
      data.at(-1) === 0xd9
    );
  }, "Choose a small JPEG profile picture.");
export const accountEditInput = z
  .object({
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_]{3,24}$/)
      .nullable()
      .optional(),
    avatar: avatar.nullable().optional(),
    preferredWallet: z.string().uuid().nullable().optional(),
    dailyLimit: z
      .string()
      .regex(/^\d{1,18}$/)
      .nullable()
      .optional(),
    coolingDays: z.union([z.literal(1), z.literal(7)]).optional(),
    matchReminders: z.boolean().optional(),
    coownerInvites: z.boolean().optional(),
    results: z.boolean().optional(),
    payouts: z.boolean().optional(),
    activityReminders: z.boolean().optional(),
  })
  .strict();
export const referralInput = z
  .object({ code: z.string().regex(/^[a-f0-9]{24}$/) })
  .strict();

async function ensureSettings(db: Tx, userId: string) {
  await db.query(
    "INSERT INTO consumer.account_settings(user_id,referral_code) VALUES($1,$2) ON CONFLICT(user_id) DO NOTHING",
    [userId, randomBytes(12).toString("hex")],
  );
}

type SettingsRow = {
  username: string | null;
  avatar: string | null;
  preferredWallet: string | null;
  dailyLimit: string | null;
  coolingUntil: Date | null;
  matchReminders: boolean;
  coownerInvites: boolean;
  results: boolean;
  payouts: boolean;
  activityReminders: boolean;
  referralCode: string;
  memberSince: Date;
};
async function readSettings(db: Tx, actor: Principal) {
  await ensureSettings(db, actor.userId);
  const row = (
    await db.query<SettingsRow>(
      `SELECT a.username,a.avatar,CASE WHEN w.revoked=false THEN a.preferred_wallet END AS "preferredWallet",
     a.daily_limit::text AS "dailyLimit", a.cooling_until AS "coolingUntil",
     a.match_reminders AS "matchReminders", a.coowner_invites AS "coownerInvites",
     a.results,a.payouts,a.activity_reminders AS "activityReminders",a.referral_code AS "referralCode",u.created_at AS "memberSince"
     FROM consumer.account_settings a JOIN consumer.users u ON u.id=a.user_id
     LEFT JOIN consumer.wallet_links w ON w.id=a.preferred_wallet AND w.user_id=a.user_id
     WHERE a.user_id=$1`,
      [actor.userId],
    )
  ).rows[0];
  if (!row) throw new Error("Missing account settings");
  return row;
}

/**
 * Spend counted against the 24-hour limit. Each payment counts once, at the amount the server
 * prepared: tracked operations (minus those that ended failed or expired, where nothing moved),
 * then authorizations from before tracking, then verified receipts with neither. A receipt never
 * adds to an amount already counted, so an extra receipt can't inflate usage.
 */
async function authorizedAmount(db: Tx, userId: string) {
  const tracked = await opsReady(db);
  const untracked = (alias: string) =>
    tracked ? `AND NOT EXISTS(SELECT 1 FROM consumer.chain_transactions o WHERE o.signature=${alias}.signature)` : "";
  const row = (
    await db.query<{ amount: string }>(
      `
    SELECT COALESCE(sum(amount),0)::text AS amount FROM (
      ${tracked ? `SELECT o.amount FROM consumer.chain_transactions o WHERE o.user_id=$1
        AND o.action IN ('pool.stake','parlay.ticket','parlay.fund') AND o.amount IS NOT NULL
        AND o.prepared_at>now()-interval '24 hours' AND o.status NOT IN ('failed','expired')
      UNION ALL` : ""}
      SELECT a.amount FROM consumer.account_funding_authorizations a WHERE a.user_id=$1 AND a.created_at>now()-interval '24 hours'
        ${untracked("a")}
      UNION ALL SELECT r.amount FROM consumer.market_receipts r WHERE r.user_id=$1 AND r.kind='stake' AND r.created_at>now()-interval '24 hours'
        AND NOT EXISTS(SELECT 1 FROM consumer.account_funding_authorizations a WHERE a.signature=r.signature) ${untracked("r")}
      UNION ALL SELECT r.amount FROM consumer.market_parlay_receipts r WHERE r.user_id=$1 AND r.kind IN ('ticket','fund') AND r.created_at>now()-interval '24 hours'
        AND NOT EXISTS(SELECT 1 FROM consumer.account_funding_authorizations a WHERE a.signature=r.signature) ${untracked("r")}
    ) entries`,
      [userId],
    )
  ).rows[0];
  return BigInt(row?.amount ?? "0");
}

export async function accountDetails(db: Tx, actor: Principal) {
  await requireAccount(db);
  const settings = await readSettings(db, actor);
  const [sessions, referrals, spent] = await Promise.all([
    db.query<{
      id: string;
      device: string;
      lastSeen: Date;
      revokedAt: Date | null;
    }>(
      `SELECT session_id AS id,device,last_seen AS "lastSeen",revoked_at AS "revokedAt"
       FROM consumer.account_sessions WHERE user_id=$1 AND last_seen>now()-interval '30 days' ORDER BY last_seen DESC`,
      [actor.userId],
    ),
    db.query<{ createdAt: Date }>(
      `SELECT created_at AS "createdAt" FROM consumer.account_referrals WHERE referrer_id=$1 ORDER BY created_at DESC`,
      [actor.userId],
    ),
    authorizedAmount(db, actor.userId),
  ]);
  const notificationsEnabled =
    (
      await db.query<{ notifications: boolean }>(
        "SELECT notifications FROM consumer.account_preferences WHERE user_id=$1",
        [actor.userId],
      )
    ).rows[0]?.notifications ?? true;
  const referred =
    (
      await db.query(
        "SELECT 1 FROM consumer.account_referrals WHERE referred_id=$1",
        [actor.userId],
      )
    ).rows.length > 0;
  return {
    ...settings,
    notificationsEnabled,
    authorizedToday: spent.toString(),
    sessions: sessions.rows.map((s) => ({
      ...s,
      current: s.id === actor.sessionId,
    })),
    referrals: referrals.rows,
    referred,
  };
}

export async function updateAccount(
  db: Database,
  actor: Principal,
  patch: z.infer<typeof accountEditInput>,
) {
  await requireAccount(db);
  await db.transaction(async (tx) => {
    await ensureSettings(tx, actor.userId);
    const current = (
      await tx.query<{ cooling: Date | null; dailyLimit: string | null }>(
        'SELECT cooling_until AS cooling,daily_limit::text AS "dailyLimit" FROM consumer.account_settings WHERE user_id=$1 FOR UPDATE',
        [actor.userId],
      )
    ).rows[0]!;
    if (patch.preferredWallet) {
      const w = await tx.query(
        "SELECT id FROM consumer.wallet_links WHERE id=$1 AND user_id=$2 AND NOT revoked",
        [patch.preferredWallet, actor.userId],
      );
      if (!w.rows.length) fail("NOT_FOUND", "Linked wallet not found.");
    }
    if (
      patch.dailyLimit !== undefined &&
      current.cooling &&
      new Date(current.cooling).getTime() > Date.now() &&
      (patch.dailyLimit === null ||
        (current.dailyLimit !== null &&
          BigInt(patch.dailyLimit) > BigInt(current.dailyLimit)))
    )
      fail(
        "FORBIDDEN",
        "You can only lower your spending limit during a cooling-off period.",
      );
    try {
      await tx.query(
        `UPDATE consumer.account_settings SET
        username=CASE WHEN $2 THEN $3 ELSE username END, avatar=CASE WHEN $4 THEN $5 ELSE avatar END,
        preferred_wallet=CASE WHEN $6 THEN $7::uuid ELSE preferred_wallet END,
        daily_limit=CASE WHEN $8 THEN $9::numeric ELSE daily_limit END,
        cooling_until=CASE WHEN $10::int IS NULL THEN cooling_until ELSE GREATEST(COALESCE(cooling_until,now()), now()+($10*interval '1 day')) END,
        match_reminders=COALESCE($11,match_reminders),coowner_invites=COALESCE($12,coowner_invites),
        results=COALESCE($13,results),payouts=COALESCE($14,payouts),activity_reminders=COALESCE($15,activity_reminders),updated_at=now()
        WHERE user_id=$1`,
        [
          actor.userId,
          patch.username !== undefined,
          patch.username ?? null,
          patch.avatar !== undefined,
          patch.avatar ?? null,
          patch.preferredWallet !== undefined,
          patch.preferredWallet ?? null,
          patch.dailyLimit !== undefined,
          patch.dailyLimit ?? null,
          patch.coolingDays ?? null,
          patch.matchReminders ?? null,
          patch.coownerInvites ?? null,
          patch.results ?? null,
          patch.payouts ?? null,
          patch.activityReminders ?? null,
        ],
      );
    } catch (e) {
      if ((e as { code?: string }).code === "23505")
        fail("CONFLICT", "That username is already taken.");
      throw e;
    }
  });
  return accountDetails(db, actor);
}

export async function claimReferral(
  db: Database,
  actor: Principal,
  code: string,
) {
  await requireAccount(db);
  await db.transaction(async (tx) => {
    // Only newly created accounts can attribute a referral; retries remain idempotent.
    const existing = (
      await tx.query<{ referrer_id: string }>(
        "SELECT referrer_id FROM consumer.account_referrals WHERE referred_id=$1",
        [actor.userId],
      )
    ).rows[0];
    const referrer = (
      await tx.query<{ user_id: string }>(
        "SELECT user_id FROM consumer.account_settings WHERE referral_code=$1",
        [code],
      )
    ).rows[0];
    if (!referrer || referrer.user_id === actor.userId)
      return fail("INVALID_INPUT", "This referral code is unavailable.");
    if (existing) {
      if (existing.referrer_id !== referrer.user_id)
        fail("CONFLICT", "This account already has a referral.");
      return;
    }
    const eligible = await tx.query(
      "SELECT id FROM consumer.users WHERE id=$1 AND created_at>now()-interval '24 hours'",
      [actor.userId],
    );
    if (!eligible.rows.length)
      fail("EXPIRED", "Referrals are available during your first 24 hours.");
    await tx.query(
      "INSERT INTO consumer.account_referrals(referred_id,referrer_id) VALUES($1,$2) ON CONFLICT(referred_id) DO NOTHING",
      [actor.userId, referrer.user_id],
    );
    const result = (
      await tx.query<{ referrer_id: string }>(
        "SELECT referrer_id FROM consumer.account_referrals WHERE referred_id=$1",
        [actor.userId],
      )
    ).rows[0];
    if (result?.referrer_id !== referrer.user_id)
      fail("CONFLICT", "This account already has a referral.");
  });
  return { claimed: true };
}

export async function trackAccountSession(
  db: Tx,
  actor: Principal,
  device: string,
) {
  if (!(await accountReady(db))) return;
  const row = (
    await db.query<{ revoked_at: Date | null }>(
      `
    INSERT INTO consumer.account_sessions(user_id,session_id,device) VALUES($1,$2,$3)
    ON CONFLICT(user_id,session_id) DO UPDATE SET last_seen=CASE WHEN consumer.account_sessions.revoked_at IS NULL AND consumer.account_sessions.last_seen<now()-interval '5 minutes' THEN now() ELSE consumer.account_sessions.last_seen END
    RETURNING revoked_at`,
      [actor.userId, actor.sessionId, device.slice(0, 160) || "Browser"],
    )
  ).rows[0];
  if (row?.revoked_at)
    fail("AUTH_REQUIRED", "This session was signed out. Sign in again.");
}
export async function revokeOtherSessions(db: Tx, actor: Principal) {
  await requireAccount(db);
  await db.query(
    "UPDATE consumer.account_sessions SET revoked_at=now() WHERE user_id=$1 AND session_id<>$2 AND revoked_at IS NULL",
    [actor.userId, actor.sessionId],
  );
  return { revoked: true };
}

function signature58(bytes: Uint8Array) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let value = BigInt("0x" + Buffer.from(bytes).toString("hex")),
    output = "";
  while (value) {
    output = alphabet[Number(value % 58n)] + output;
    value /= 58n;
  }
  for (const byte of bytes) {
    if (byte) break;
    output = "1" + output;
  }
  return output;
}

/** Reserve each relayer-signed funding authorization once, before it can leave the API. */
export async function reserveFunding(
  db: Database,
  actor: Principal,
  amount: bigint,
  transaction: string,
) {
  if (!(await accountReady(db))) return;
  const signature = Transaction.from(
    Buffer.from(transaction, "base64"),
  ).signature;
  if (!signature) throw new Error("Missing relayer signature");
  await db.transaction((tx) => reserveFundingIn(tx, actor, amount, signature58(signature)));
}

/**
 * reserveFunding inside a caller's transaction, keyed by the base58 relayer signature. The
 * operations module calls it in the same transaction that records the operation, so a refused
 * limit never leaves a waiting operation behind.
 */
export async function reserveFundingIn(
  tx: Tx,
  actor: Principal,
  amount: bigint,
  signature: string,
) {
  if (!(await accountReady(tx))) return;
  await ensureSettings(tx, actor.userId);
  const settings = (
    await tx.query<{ limit: string | null; cooling: Date | null }>(
      "SELECT daily_limit::text AS limit,cooling_until AS cooling FROM consumer.account_settings WHERE user_id=$1 FOR UPDATE",
      [actor.userId],
    )
  ).rows[0]!;
  if (settings.cooling && new Date(settings.cooling).getTime() > Date.now())
    fail("FORBIDDEN", "Your cooling-off period is active.", { reason: "COOLING_OFF" });
  if (
    (
      await tx.query(
        "SELECT 1 FROM consumer.account_funding_authorizations WHERE signature=$1 AND user_id=$2",
        [signature, actor.userId],
      )
    ).rows.length
  )
    return;
  if (
    settings.limit !== null &&
    (await authorizedAmount(tx, actor.userId)) + amount >
      BigInt(settings.limit)
  )
    fail("FORBIDDEN", "This exceeds your 24-hour spending limit.", { reason: "LIMIT_EXCEEDED" });
  await tx.query(
    "INSERT INTO consumer.account_funding_authorizations(signature,user_id,amount) VALUES($1,$2,$3)",
    [signature, actor.userId, amount.toString()],
  );
}

/** Reject obvious denials before allocating a faucet grant; reserveFunding repeats under the row lock. */
export async function checkFundingAllowed(
  db: Tx,
  actor: Principal,
  amount: bigint,
) {
  if (!(await accountReady(db))) return;
  const settings = await readSettings(db, actor);
  if (
    settings.coolingUntil &&
    new Date(settings.coolingUntil).getTime() > Date.now()
  )
    fail("FORBIDDEN", "Your cooling-off period is active.", { reason: "COOLING_OFF" });
  if (
    settings.dailyLimit !== null &&
    (await authorizedAmount(db, actor.userId)) + amount >
      BigInt(settings.dailyLimit)
  )
    fail("FORBIDDEN", "This exceeds your 24-hour spending limit.", { reason: "LIMIT_EXCEEDED" });
}
/** A Blink POST has only a public wallet address, not a verified account session.
 * Never let a third party consume another account's budget by preparing a transaction.
 * Controlled wallets must use authenticated funding so limits cannot be bypassed via Blinks.
 */
export async function checkBlinkFunding(
  db: Tx,
  network: string,
  address: string,
) {
  if (!(await accountReady(db))) return;
  const row = (
    await db.query<{ limit: string | null; cooling: Date | null }>(
      `SELECT a.daily_limit::text AS limit,a.cooling_until AS cooling
    FROM consumer.wallet_links w JOIN consumer.account_settings a ON a.user_id=w.user_id
    WHERE w.namespace='solana' AND w.network=$1 AND w.address=$2`,
      [network, address],
    )
  ).rows[0];
  if (
    row &&
    (row.limit !== null ||
      (row.cooling && new Date(row.cooling).getTime() > Date.now()))
  )
    fail(
      "FORBIDDEN",
      "Use the signed-in Sledge app for this wallet because play controls are enabled.",
    );
}
