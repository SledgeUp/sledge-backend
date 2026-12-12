import type { Hono } from "hono";
import { z } from "zod";
import {
  ConsumerError,
  type ActivityItem,
  type MatchdayParticipation,
  type Principal,
  type ReminderLead,
  type Rsvp,
} from "@vertigo/consumer-contracts";
import type { Database, Tx } from "./db";
import { rate, socialAccess } from "./social";
import type { ChainPool, SolanaChain } from "./markets/solana/chain";
import { matchdayParticipationMigration } from "./db/matchday-participation-migrations";

type Env = { Variables: { actor: Principal | null } };
type ReminderChain = Pick<SolanaChain, "cluster" | "programId"> & {
  readPools(
    addresses: string[],
  ): Promise<(Pick<ChainPool, "status" | "closeAt"> | null)[]>;
};
type Item = Omit<ActivityItem, "readAt">;
type ParticipationRow = { rsvp: Rsvp | null; leadMinutes: ReminderLead | null };
const uuid = z.string().uuid();
const lead = z.union([z.literal(15), z.literal(30), z.literal(60)]).nullable();
const update = z.union([
  z.object({ rsvp: z.enum(["going", "maybe"]).nullable() }).strict(),
  z.object({ leadMinutes: lead }).strict(),
]);
const hour = 3_600_000;
const fail = (
  code: ConstructorParameters<typeof ConsumerError>[0],
  message: string,
): never => {
  throw new ConsumerError(code, message);
};
const iso = (date: Date | string) => new Date(date).toISOString();

async function enabled(db: Tx) {
  const { rows } = await db.query(
    "SELECT id FROM consumer.migrations WHERE id=$1",
    [matchdayParticipationMigration.id],
  );
  return rows.length > 0;
}
export async function recordMatchdayScheduleChange(
  tx: Tx,
  roomId: string,
  prior: Date,
  next: string,
) {
  if (+new Date(prior) === Date.parse(next) || !(await enabled(tx))) return;
  await tx.query(
    "UPDATE consumer.matchdays SET schedule_changed_at=now() WHERE room_id=$1",
    [roomId],
  );
}
async function readParticipation(
  tx: Tx,
  groupId: string,
  roomId: string,
  userId: string,
): Promise<MatchdayParticipation> {
  const [people, pools, prefs] = await Promise.all([
    tx.query<ParticipationRow & { userId: string; displayName: string }>(
      `SELECT p.user_id AS "userId",u.display_name AS "displayName",p.rsvp,p.lead_minutes AS "leadMinutes"
       FROM consumer.matchday_participation p JOIN consumer.users u ON u.id=p.user_id AND u.status='active'
       JOIN consumer.memberships m ON m.group_id=$2 AND m.user_id=p.user_id AND m.active
       WHERE p.room_id=$1 AND (p.rsvp IS NOT NULL OR p.user_id=$3)
       ORDER BY u.display_name,p.user_id`,
      [roomId, groupId, userId],
    ),
    tx.query<MatchdayParticipation["poolReminders"][number]>(
      `SELECT r.pool_id AS "poolId",r.lead_minutes AS "leadMinutes"
       FROM consumer.matchday_pool_reminders r JOIN consumer.market_pools p ON p.id=r.pool_id
       WHERE p.room_id=$1 AND p.group_id=$2 AND r.user_id=$3 AND p.close_at>now()`,
      [roomId, groupId, userId],
    ),
    tx.query<{ enabled: boolean }>(
      `SELECT COALESCE(p.notifications,true) AND COALESCE(s.match_reminders,true) AS enabled
       FROM consumer.users u LEFT JOIN consumer.account_preferences p ON p.user_id=u.id
       LEFT JOIN consumer.account_settings s ON s.user_id=u.id WHERE u.id=$1`,
      [userId],
    ),
  ]);
  const own = people.rows.find((person) => person.userId === userId);
  return {
    rsvp: own?.rsvp ?? null,
    leadMinutes: own?.leadMinutes ?? null,
    remindersEnabled: prefs.rows[0]?.enabled ?? true,
    attendees: people.rows.flatMap(({ userId, displayName, rsvp }) =>
      rsvp ? [{ userId, displayName, rsvp }] : [],
    ),
    poolReminders: pools.rows,
  };
}

export function mountMatchdayParticipation(
  app: Hono<Env>,
  db: Database,
  chain?: ReminderChain,
) {
  const root = "/groups/:groupId/matchdays/:roomId/participation";
  const authorized = async (
    tx: Tx,
    c: {
      get(key: "actor"): Principal | null;
      req: { param(name: string): string | undefined };
    },
  ) => {
    const actor =
      c.get("actor") ?? fail("AUTH_REQUIRED", "Sign in to continue.");
    const groupId = uuid.parse(c.req.param("groupId")),
      roomId = uuid.parse(c.req.param("roomId"));
    await socialAccess.authorize(tx, actor, "market.commit", groupId);
    if (!(await enabled(tx)))
      fail("UNAVAILABLE", "Matchday RSVPs are being enabled.");
    const day = (
      await tx.query<{ starts_at: Date }>(
        `SELECT d.starts_at FROM consumer.matchdays d JOIN consumer.rooms r ON r.id=d.room_id
       WHERE r.group_id=$1 AND d.room_id=$2`,
        [groupId, roomId],
      )
    ).rows[0];
    if (!day) return fail("NOT_FOUND", "Matchday not found.");
    return { actor, groupId, roomId, startsAt: +new Date(day.starts_at) };
  };
  app.get(root, async (c) => {
    const data = await db.transaction(async (tx) => {
      const { actor, groupId, roomId } = await authorized(tx, c);
      return readParticipation(tx, groupId, roomId, actor.userId);
    });
    return c.json({ ok: true, data });
  });
  app.patch(root, async (c) => {
    const input = update.parse(await c.req.json());
    const data = await db.transaction(async (tx) => {
      const { actor, groupId, roomId, startsAt } = await authorized(tx, c);
      await rate(tx, actor, "matchday-participation", 90);
      const prior = (
        await tx.query<ParticipationRow>(
          `SELECT rsvp,lead_minutes AS "leadMinutes" FROM consumer.matchday_participation WHERE room_id=$1 AND user_id=$2`,
          [roomId, actor.userId],
        )
      ).rows[0];
      if (
        startsAt <= Date.now() &&
        (("rsvp" in input && input.rsvp !== null) ||
          ("leadMinutes" in input && input.leadMinutes !== null))
      )
        fail("CONFLICT", "This matchday has already started.");
      const rsvp = "rsvp" in input ? input.rsvp : (prior?.rsvp ?? null);
      const minutes =
        "leadMinutes" in input
          ? input.leadMinutes
          : (prior?.leadMinutes ?? null);
      if (rsvp === null && minutes === null) {
        await tx.query(
          "DELETE FROM consumer.matchday_participation WHERE room_id=$1 AND user_id=$2",
          [roomId, actor.userId],
        );
      } else {
        await tx.query(
          `INSERT INTO consumer.matchday_participation(room_id,user_id,rsvp,lead_minutes) VALUES($1,$2,$3,$4)
          ON CONFLICT(room_id,user_id) DO UPDATE SET rsvp=EXCLUDED.rsvp,lead_minutes=EXCLUDED.lead_minutes`,
          [roomId, actor.userId, rsvp, minutes],
        );
      }
      return readParticipation(tx, groupId, roomId, actor.userId);
    });
    return c.json({ ok: true, data });
  });
  app.patch(root + "/pools/:poolId", async (c) => {
    const { leadMinutes } = z
      .object({ leadMinutes: lead })
      .strict()
      .parse(await c.req.json());
    const poolId = uuid.parse(c.req.param("poolId"));
    const data = await db.transaction(async (tx) => {
      const { actor, groupId, roomId } = await authorized(tx, c);
      await rate(tx, actor, "matchday-participation", 90);
      const pool = (
        await tx.query<{
          address: string;
          cluster: string;
          program_id: string;
        }>(
          `SELECT address,cluster,program_id FROM consumer.market_pools
         WHERE id=$1 AND group_id=$2 AND room_id=$3 AND confirmed_at IS NOT NULL AND stream_id IS NULL`,
          [poolId, groupId, roomId],
        )
      ).rows[0];
      if (!pool) return fail("NOT_FOUND", "Pool not found in this matchday.");
      if (leadMinutes === null) {
        await tx.query(
          "DELETE FROM consumer.matchday_pool_reminders WHERE pool_id=$1 AND user_id=$2",
          [poolId, actor.userId],
        );
      } else {
        if (
          !chain ||
          pool.cluster !== chain.cluster ||
          pool.program_id !== chain.programId
        )
          return fail(
            "UNAVAILABLE",
            "Couldn't check whether this pool is open.",
          );
        const [state] = await chain
          .readPools([pool.address])
          .catch(() =>
            fail("UNAVAILABLE", "Couldn't check whether this pool is open."),
          );
        if (state?.status !== "open" || state.closeAt * 1000 <= Date.now())
          fail("CONFLICT", "This pool is closed.");
        await tx.query(
          `INSERT INTO consumer.matchday_pool_reminders(pool_id,user_id,lead_minutes) VALUES($1,$2,$3)
          ON CONFLICT(pool_id,user_id) DO UPDATE SET lead_minutes=EXCLUDED.lead_minutes`,
          [poolId, actor.userId, leadMinutes],
        );
      }
      return readParticipation(tx, groupId, roomId, actor.userId);
    });
    return c.json({ ok: true, data });
  });
}

export async function matchdayActivity(
  db: Tx,
  userId: string,
  chain?: ReminderChain,
): Promise<{ items: Item[]; partial: boolean }> {
  if (!(await enabled(db))) return { items: [], partial: false };
  const [days, pools] = await Promise.all([
    db.query<{
      room_id: string;
      group_id: string;
      name: string;
      starts_at: Date;
      lead_minutes: number | null;
      schedule_changed_at: Date | null;
      followed_at: Date;
    }>(
      `SELECT p.room_id,r.group_id,r.name,d.starts_at,p.lead_minutes,d.schedule_changed_at,p.followed_at
       FROM consumer.matchday_participation p JOIN consumer.matchdays d ON d.room_id=p.room_id JOIN consumer.rooms r ON r.id=d.room_id
       JOIN consumer.memberships m ON m.group_id=r.group_id AND m.user_id=p.user_id AND m.active
       WHERE p.user_id=$1 AND (
         (d.starts_at>now() AND d.starts_at-p.lead_minutes*interval '1 minute'<=now())
         OR (d.schedule_changed_at>p.followed_at AND d.schedule_changed_at>=now()-interval '30 days')
       )
       ORDER BY GREATEST(d.schedule_changed_at,LEAST(d.starts_at,now())) DESC LIMIT 100`,
      [userId],
    ),
    chain
      ? db.query<{ address: string; question: string; lead_minutes: number }>(
          `SELECT p.address,p.question,r.lead_minutes FROM consumer.matchday_pool_reminders r
       JOIN consumer.market_pools p ON p.id=r.pool_id JOIN consumer.rooms room ON room.id=p.room_id AND room.group_id=p.group_id
       JOIN consumer.matchdays d ON d.room_id=room.id JOIN consumer.memberships m ON m.group_id=p.group_id AND m.user_id=r.user_id AND m.active
       WHERE r.user_id=$1 AND p.confirmed_at IS NOT NULL AND p.stream_id IS NULL AND p.cluster=$2 AND p.program_id=$3
         AND p.close_at BETWEEN now() AND now()+interval '1 hour' ORDER BY p.close_at,p.id LIMIT 100`,
          [userId, chain.cluster, chain.programId],
        )
      : { rows: [] },
  ]);
  const now = Date.now(),
    items: Item[] = [];
  for (const day of days.rows) {
    const start = +new Date(day.starts_at),
      followed = +new Date(day.followed_at);
    const target = {
      kind: "matchday",
      groupId: day.group_id,
      roomId: day.room_id,
    } as const;
    const changed = day.schedule_changed_at
      ? +new Date(day.schedule_changed_at)
      : 0;
    if (changed > followed && changed >= now - 30 * 24 * hour) {
      items.push({
        id: `schedule:${day.room_id}:${changed}`,
        kind: "reminder",
        title: day.name + " was rescheduled",
        detail:
          "New start: " +
          new Date(start).toUTCString() +
          ". Open the matchday to export the updated calendar event.",
        occurredAt: iso(new Date(changed)),
        needsAction: false,
        target,
      });
    }
    const due = day.lead_minutes ? start - day.lead_minutes * 60_000 : Infinity;
    if (due <= now && now < start) {
      items.push({
        id: `matchday:${day.room_id}:${start}`,
        kind: "reminder",
        title: day.name + " starts soon",
        detail: "Starts " + new Date(start).toUTCString() + ".",
        occurredAt: iso(new Date(Math.max(due, followed))),
        needsAction: false,
        target,
      });
    }
  }
  if (!chain || !pools.rows.length) return { items, partial: false };
  try {
    const states = await chain.readPools(
      pools.rows.map((pool) => pool.address),
    );
    for (const [index, pool] of pools.rows.entries()) {
      const state = states[index];
      if (state?.status !== "open") continue;
      const close = state.closeAt * 1000,
        due = close - pool.lead_minutes * 60_000;
      if (due <= now && now < close)
        items.push({
          id: `deadline:${pool.address}:${state.closeAt}`,
          kind: "reminder",
          title: "Entries close soon",
          detail: pool.question,
          occurredAt: iso(new Date(due)),
          needsAction: true,
          target: { kind: "pool", address: pool.address },
        });
    }
    return { items, partial: states.length !== pools.rows.length };
  } catch {
    return { items, partial: true };
  }
}
