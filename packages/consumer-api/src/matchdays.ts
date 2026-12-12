import { randomUUID } from "node:crypto";
import type { Context, Hono } from "hono";
import { z } from "zod";
import {
  ConsumerError,
  type Principal,
  matchdayInput,
  type Matchday,
  type MatchdayInput,
  type MatchdayCall,
  type MatchdayScore,
  type GroupSeasonStandings,
  type GroupSeasonStanding,
} from "@vertigo/consumer-contracts";
import type { Database, Tx } from "./db";
import { rate, socialAccess } from "./social";
import { recordMatchdayScheduleChange } from "./matchday-participation";
import type { FootballData } from "./resolution/football-data";
import type { ChainPool, SolanaChain } from "./markets/solana/chain";

export type StandingsChain = Pick<SolanaChain, "cluster" | "programId"> & {
  readPools(addresses: string[]): Promise<(Pick<ChainPool, "status" | "outcome"> | null)[]>;
};
export type SeasonPick = Omit<MatchdayCall, "poolId"> & { address: string; roomId: string };

type Env = { Variables: { actor: Principal | null } };
const uuid = z.string().uuid();
const fail = (
  code: ConstructorParameters<typeof ConsumerError>[0],
  message: string,
): never => {
  throw new ConsumerError(code, message);
};
const actorOf = (c: { get: (key: "actor") => Principal | null }) =>
  c.get("actor") ?? fail("AUTH_REQUIRED", "Sign in to continue.");
const ready = async (db: Tx) => {
  const r = await db.query(
    "SELECT id FROM consumer.migrations WHERE id='social_0002_matchdays'",
  );
  if (!r.rows.length)
    fail(
      "UNAVAILABLE",
      "Matchdays are being enabled. Existing rooms still work.",
    );
};
type Row = {
  room_id: string;
  name: string;
  description: string;
  sport: Matchday["sport"];
  starts_at: Date;
  score_provider: "football-data" | "cricketdata" | null;
  score_ref: string | null;
  version: number;
};
async function readDays(db: Tx, groupId: string): Promise<Matchday[]> {
  const rows = (
    await db.query<Row>(
      "SELECT d.*,r.name,r.description FROM consumer.matchdays d JOIN consumer.rooms r ON r.id=d.room_id WHERE r.group_id=$1 ORDER BY d.starts_at DESC LIMIT 100",
      [groupId],
    )
  ).rows;
  const [pools, parlays] = await Promise.all([
    db.query<{ room_id: string; id: string }>(
      "SELECT p.room_id,p.id FROM consumer.market_pools p JOIN consumer.matchdays d ON d.room_id=p.room_id WHERE p.group_id=$1 AND p.stream_id IS NULL AND p.confirmed_at IS NOT NULL",
      [groupId],
    ),
    db.query<{ room_id: string; parlay_id: string }>(
      "SELECT l.room_id,l.parlay_id FROM consumer.matchday_parlays l JOIN consumer.market_parlays p ON p.id=l.parlay_id WHERE p.group_id=$1 AND p.confirmed_at IS NOT NULL",
      [groupId],
    ),
  ]);
  return rows.map((r) => ({
    roomId: r.room_id,
    name: r.name,
    description: r.description,
    sport: r.sport,
    startsAt: new Date(r.starts_at).toISOString(),
    score:
      r.score_provider && r.score_ref
        ? { provider: r.score_provider, ref: r.score_ref }
        : null,
    version: r.version,
    poolIds: pools.rows.filter((p) => p.room_id === r.room_id).map((p) => p.id),
    parlayIds: parlays.rows
      .filter((p) => p.room_id === r.room_id)
      .map((p) => p.parlay_id),
  }));
}
async function validateLinks(tx: Tx, groupId: string, input: MatchdayInput) {
  if (
    (input.score?.provider === "football-data" && input.sport !== "football") ||
    (input.score?.provider === "cricketdata" && input.sport !== "cricket")
  )
    fail("INVALID_INPUT", "Choose a score source for this sport.");
  const actual = new Set(input.parlayIds);
  if (actual.size !== input.parlayIds.length)
    fail("INVALID_INPUT", "A parlay can only be included once.");
  if (actual.size) {
    const found = (
      await tx.query<{ id: string }>(
        "SELECT id FROM consumer.market_parlays WHERE group_id=$1 AND confirmed_at IS NOT NULL AND id=ANY($2::uuid[])",
        [groupId, input.parlayIds],
      )
    ).rows;
    if (found.length !== actual.size)
      fail("INVALID_INPUT", "Choose published parlays from this group.");
  }
}
async function updateLinks(tx: Tx, roomId: string, ids: string[]) {
  await tx.query("DELETE FROM consumer.matchday_parlays WHERE room_id=$1", [
    roomId,
  ]);
  for (const id of ids)
    await tx.query(
      "INSERT INTO consumer.matchday_parlays(room_id,parlay_id) VALUES($1,$2)",
      [roomId, id],
    );
}
async function verifyDay(tx: Tx, groupId: string, roomId: string) {
  const row = (
    await tx.query<Row>(
      "SELECT d.*,r.name,r.description FROM consumer.matchdays d JOIN consumer.rooms r ON r.id=d.room_id WHERE d.room_id=$1 AND r.group_id=$2",
      [roomId, groupId],
    )
  ).rows[0];
  if (!row) return fail("NOT_FOUND", "Matchday not found.");
  return row;
}
export function rankSeason(
  picks: SeasonPick[],
  outcomes: Map<string, "yes" | "no">,
): Pick<GroupSeasonStandings, "rows" | "pools" | "matchdays"> {
  const rows = new Map<string, Omit<GroupSeasonStanding, "rank">>();
  const matchdays = new Set<string>();
  const pools = new Set<string>();
  for (const pick of picks) {
    const outcome = outcomes.get(pick.address);
    if (!outcome) continue;
    matchdays.add(pick.roomId);
    pools.add(pick.address);
    const row = rows.get(pick.userId) ?? {
      userId: pick.userId,
      displayName: pick.displayName,
      correct: 0,
      settled: 0,
    };
    row.settled++;
    if (pick.side === outcome) row.correct++;
    rows.set(row.userId, row);
  }
  const ordered = [...rows.values()].sort((a, b) =>
    b.correct * a.settled - a.correct * b.settled ||
    b.settled - a.settled ||
    a.displayName.localeCompare(b.displayName) ||
    a.userId.localeCompare(b.userId),
  );
  let rank = 0;
  return {
    rows: ordered.map((row, index) => {
      const prior = ordered[index - 1];
      if (!prior || prior.settled !== row.settled || prior.correct !== row.correct) rank = index + 1;
      return { ...row, rank };
    }),
    pools: pools.size,
    matchdays: matchdays.size,
  };
}

export function mountMatchdays(
  app: Hono<Env>,
  db: Database,
  football?: FootballData,
  chain?: StandingsChain,
) {
  const root = "/groups/:groupId/matchdays";
  const group = (c: Context<Env>) => uuid.parse(c.req.param("groupId"));
  const room = (c: Context<Env>) => uuid.parse(c.req.param("roomId"));
  const member = async (
    tx: Tx,
    c: { get: (key: "actor") => Principal | null },
    groupId: string,
    host = false,
  ) => {
    const a = actorOf(c);
    await socialAccess.authorize(
      tx,
      a,
      host ? "market.publish" : "market.commit",
      groupId,
    );
    await ready(tx);
    return a;
  };
  app.get(root, async (c) =>
    c.json({
      ok: true,
      data: await db.transaction(async (tx) => {
        const id = group(c);
        await member(tx, c, id);
        return readDays(tx, id);
      }),
    }),
  );
  app.get(root + "/standings", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const current = new Date().getUTCFullYear();
    const season = z.string().regex(/^\d{4}$/).transform(Number)
      .pipe(z.number().int().min(1900).max(9998))
      .parse(c.req.query("season") ?? String(current));
    const id = group(c);
    const { seasons, picks } = await db.transaction(async (tx) => {
      await member(tx, c, id);
      if (!chain) return fail("UNAVAILABLE", "Season standings are unavailable.");
      const years = await tx.query<{ season: number }>(
        `SELECT DISTINCT EXTRACT(YEAR FROM d.starts_at AT TIME ZONE 'UTC')::int AS season
         FROM consumer.matchdays d JOIN consumer.rooms r ON r.id=d.room_id
         WHERE r.group_id=$1`,
        [id],
      );
      const picks = await tx.query<SeasonPick>(
        `SELECT p.address,d.room_id AS "roomId",c.user_id AS "userId",u.display_name AS "displayName",c.side
         FROM consumer.matchday_calls c JOIN consumer.matchdays d ON d.room_id=c.room_id
         JOIN consumer.market_pools p ON p.id=c.pool_id AND p.room_id=d.room_id AND p.group_id=$1
         JOIN consumer.users u ON u.id=c.user_id AND u.status='active'
         JOIN consumer.memberships m ON m.group_id=p.group_id AND m.user_id=c.user_id AND m.active
         WHERE d.starts_at >= $2::timestamptz AND d.starts_at < $3::timestamptz
           AND p.stream_id IS NULL AND p.confirmed_at IS NOT NULL AND p.close_at <= now()
           AND p.cluster=$4 AND p.program_id=$5`,
        [id, new Date(Date.UTC(season, 0, 1)), new Date(Date.UTC(season + 1, 0, 1)), chain.cluster, chain.programId],
      );
      return {
        seasons: [...new Set([current, ...years.rows.map((row) => row.season)])]
          .filter((year) => year >= 1900 && year <= 9998)
          .sort((a, b) => b - a),
        picks: picks.rows,
      };
    });
    const addresses = [...new Set(picks.map((pick) => pick.address))];
    const outcomes = new Map<string, "yes" | "no">();
    if (addresses.length && chain) {
      const states = await chain.readPools(addresses)
        .catch(() => fail("UNAVAILABLE", "Couldn't check pool results. Try refreshing in a moment."));
      if (states.length !== addresses.length)
        return fail("UNAVAILABLE", "Couldn't check all pool results. Try refreshing in a moment.");
      for (const [index, state] of states.entries()) {
        if (state?.status === "final" && (state.outcome === "yes" || state.outcome === "no"))
          outcomes.set(addresses[index]!, state.outcome);
      }
    }
    const data: GroupSeasonStandings = { season, seasons, ...rankSeason(picks, outcomes) };
    return c.json({ ok: true, data });
  });
  app.post(root, async (c) => {
    const id = group(c),
      input = matchdayInput
        .extend({ existingRoomId: uuid.optional() })
        .parse(await c.req.json());
    const result = await db.transaction(async (tx) => {
      const a = await member(tx, c, id, true);
      await rate(tx, a, "matchday-create", 20);
      await validateLinks(tx, id, input);
      const roomId = input.existingRoomId ?? randomUUID();
      if (input.existingRoomId) {
        const r = (
          await tx.query(
            "SELECT id FROM consumer.rooms WHERE id=$1 AND group_id=$2",
            [roomId, id],
          )
        ).rows[0];
        if (!r) fail("NOT_FOUND", "Room not found.");
        if (
          (
            await tx.query(
              "SELECT room_id FROM consumer.matchdays WHERE room_id=$1",
              [roomId],
            )
          ).rows.length
        )
          fail("CONFLICT", "This room is already a matchday.");
        await tx.query(
          "UPDATE consumer.rooms SET name=$1,description=$2,version=version+1 WHERE id=$3",
          [input.name, input.description, roomId],
        );
      } else
        await tx.query(
          "INSERT INTO consumer.rooms(id,group_id,name,description) VALUES($1,$2,$3,$4)",
          [roomId, id, input.name, input.description],
        );
      await tx.query(
        "INSERT INTO consumer.matchdays(room_id,sport,starts_at,score_provider,score_ref) VALUES($1,$2,$3,$4,$5)",
        [
          roomId,
          input.sport,
          input.startsAt,
          input.score?.provider ?? null,
          input.score?.ref ?? null,
        ],
      );
      await updateLinks(tx, roomId, input.parlayIds);
      return { roomId };
    });
    return c.json({ ok: true, data: result }, 201);
  });
  app.patch(root + "/:roomId", async (c) => {
    const id = group(c),
      roomId = room(c),
      input = matchdayInput
        .extend({ version: z.number().int().positive() })
        .parse(await c.req.json());
    const result = await db.transaction(async (tx) => {
      const a = await member(tx, c, id, true);
      await rate(tx, a, "matchday-edit", 40);
      const prior = await verifyDay(tx, id, roomId);
      await validateLinks(tx, id, input);
      const updated = await tx.query(
        "UPDATE consumer.matchdays SET sport=$1,starts_at=$2,score_provider=$3,score_ref=$4,version=version+1 WHERE room_id=$5 AND version=$6 RETURNING room_id",
        [
          input.sport,
          input.startsAt,
          input.score?.provider ?? null,
          input.score?.ref ?? null,
          roomId,
          input.version,
        ],
      );
      if (!updated.rows.length)
        fail("CONFLICT", "Matchday changed. Refresh before editing.");
      await tx.query(
        "UPDATE consumer.rooms SET name=$1,description=$2,version=version+1 WHERE id=$3",
        [input.name, input.description, roomId],
      );
      await recordMatchdayScheduleChange(tx, roomId, prior.starts_at, input.startsAt);
      await updateLinks(tx, roomId, input.parlayIds);
      return { roomId };
    });
    return c.json({ ok: true, data: result });
  });
  app.get(root + "/:roomId/calls", async (c) =>
    c.json({
      ok: true,
      data: await db.transaction(async (tx) => {
        const id = group(c),
          roomId = room(c);
        const actor = await member(tx, c, id);
        await verifyDay(tx, id, roomId);
        const shared = (
          await tx.query<MatchdayCall>(
            `SELECT c.pool_id AS "poolId",c.user_id AS "userId",u.display_name AS "displayName",c.side
       FROM consumer.matchday_calls c JOIN consumer.users u ON u.id=c.user_id
       JOIN consumer.memberships m ON m.user_id=c.user_id AND m.group_id=$2 AND m.active
       WHERE c.room_id=$1 AND u.status='active' ORDER BY c.created_at ASC`,
            [roomId, id],
          )
        ).rows;
        const eligible = (
          await tx.query<{ poolId: string; side: "yes" | "no" }>(
            `SELECT r.pool_id AS "poolId",min(r.side) AS side FROM consumer.market_receipts r
          JOIN consumer.market_pools p ON p.id=r.pool_id
          WHERE p.room_id=$1 AND p.group_id=$2 AND p.confirmed_at IS NOT NULL AND p.close_at>now()
            AND r.user_id=$3 AND r.kind='stake' AND r.amount>0 AND r.side IS NOT NULL
          GROUP BY r.pool_id HAVING count(DISTINCT r.side)=1`,
            [roomId, id, actor.userId],
          )
        ).rows;
        return { shared, eligible };
      }),
    }),
  );
  app.post(root + "/:roomId/calls", async (c) => {
    const id = group(c),
      roomId = room(c),
      input = z
        .object({ poolId: uuid, side: z.enum(["yes", "no"]).nullable() })
        .strict()
        .parse(await c.req.json());
    const result = await db.transaction(async (tx) => {
      const a = await member(tx, c, id);
      await rate(tx, a, "matchday-call", 80);
      await verifyDay(tx, id, roomId);
      const p = (
        await tx.query<{ close_at: Date }>(
          "SELECT close_at FROM consumer.market_pools WHERE id=$1 AND group_id=$2 AND room_id=$3 AND confirmed_at IS NOT NULL AND stream_id IS NULL",
          [input.poolId, id, roomId],
        )
      ).rows[0];
      if (!p) fail("NOT_FOUND", "Pool not found in this matchday.");
      if (input.side === null) {
        await tx.query(
          "DELETE FROM consumer.matchday_calls WHERE pool_id=$1 AND user_id=$2",
          [input.poolId, a.userId],
        );
        return { shared: false };
      }
      if (new Date(p!.close_at).getTime() <= Date.now())
        fail("CONFLICT", "Calls can only be shared before entries close.");
      const picks = (
        await tx.query<{ side: string }>(
          "SELECT DISTINCT side FROM consumer.market_receipts WHERE pool_id=$1 AND user_id=$2 AND kind='stake' AND amount>0",
          [input.poolId, a.userId],
        )
      ).rows;
      if (picks.length !== 1 || picks[0]?.side !== input.side)
        fail(
          "FORBIDDEN",
          "Make a confirmed prediction on one side before sharing your call.",
        );
      await tx.query(
        "INSERT INTO consumer.matchday_calls(room_id,pool_id,user_id,side) VALUES($1,$2,$3,$4) ON CONFLICT(pool_id,user_id) DO UPDATE SET side=EXCLUDED.side",
        [roomId, input.poolId, a.userId, input.side],
      );
      return { shared: true };
    });
    return c.json({ ok: true, data: result });
  });
  app.get(root + "/:roomId/score", async (c) => {
    const row = await db.transaction(async (tx) => {
      const id = group(c);
      await member(tx, c, id);
      return verifyDay(tx, id, room(c));
    });
    if (
      row.score_provider !== "football-data" ||
      !row.score_ref ||
      !football?.configured
    )
      return c.json({ ok: true, data: null });
    try {
      const r = await football.match(db, Number(row.score_ref), 60);
      const m = r.body,
        score = m.score?.fullTime;
      const result: MatchdayScore = {
        title: `${m.homeTeam.name} vs ${m.awayTeam.name}`,
        scoreline:
          score && score.home !== null && score.away !== null
            ? `${score.home} – ${score.away}`
            : null,
        status: m.status,
        source: "football-data.org",
        updatedAt: r.fetchedAt.toISOString(),
      };
      return c.json({ ok: true, data: result });
    } catch {
      return c.json({ ok: true, data: null });
    }
  });
}
