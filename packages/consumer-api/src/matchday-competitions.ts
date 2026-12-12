import { randomUUID } from "node:crypto";
import type { Context, Hono } from "hono";
import { z } from "zod";
import {
  ConsumerError,
  matchdayInput,
  type CompetitionStandings,
  type GroupCompetition,
  type MatchdayRankMovement,
  type MatchdayRematch,
  type ParlayWorkshop,
  type Principal,
} from "@vertigo/consumer-contracts";
import type { Database, Tx } from "./db";
import { rate, socialAccess } from "./social";
import { rankSeason, type SeasonPick, type StandingsChain } from "./matchdays";
import { matchdayCompetitionMigration } from "./db/matchday-competition-migrations";

type Env = { Variables: { actor: Principal | null } };
type DayRow = {
  room_id: string;
  name: string;
  starts_at: Date;
  score_provider: string | null;
  score_ref: string | null;
};
const uuid = z.string().uuid();
const ids = (max: number) =>
  z
    .array(uuid)
    .max(max)
    .refine(
      (list) => new Set(list).size === list.length,
      "Each selection must be unique.",
    );
const competitionInput = z
  .object({
    name: z.string().trim().min(3).max(80),
    description: z.string().trim().max(500),
    roomIds: ids(100),
  })
  .strict();
const workshopRoot = "/groups/:groupId/parlay-workshops";
const matchdayRoot = "/groups/:groupId/matchdays";
const competitionRoot = "/groups/:groupId/matchday-competitions";
const fail = (
  code: ConstructorParameters<typeof ConsumerError>[0],
  message: string,
): never => {
  throw new ConsumerError(code, message);
};
const group = (c: Context<Env>) => uuid.parse(c.req.param("groupId"));
const param = (c: Context<Env>, key: string) => uuid.parse(c.req.param(key));
const iso = (value: Date) => new Date(value).toISOString();

async function authorize(
  tx: Tx,
  c: Context<Env>,
  host = false,
  requireMigration = true,
) {
  const actor = c.get("actor") ?? fail("AUTH_REQUIRED", "Sign in to continue.");
  await socialAccess.authorize(
    tx,
    actor,
    host ? "market.publish" : "market.commit",
    group(c),
  );
  if (
    requireMigration &&
    !(
      await tx.query("SELECT id FROM consumer.migrations WHERE id=$1", [
        matchdayCompetitionMigration.id,
      ])
    ).rows.length
  )
    fail("UNAVAILABLE", "Group competitions and workshops are being enabled.");
  return actor;
}
async function day(tx: Tx, groupId: string, roomId: string) {
  const row = (
    await tx.query<DayRow>(
      `SELECT d.room_id,r.name,d.starts_at,d.score_provider,d.score_ref FROM consumer.matchdays d
   JOIN consumer.rooms r ON r.id=d.room_id WHERE r.group_id=$1 AND d.room_id=$2`,
      [groupId, roomId],
    )
  ).rows[0];
  return row ?? fail("NOT_FOUND", "Matchday not found.");
}
export async function attachCompetitionRounds(
  tx: Tx,
  groupId: string,
  id: string,
  roomIds: string[],
  replace = false,
) {
  const competition = (
    await tx.query<{ id: string }>(
      "SELECT id FROM consumer.matchday_competitions WHERE group_id=$1 AND id=$2",
      [groupId, id],
    )
  ).rows[0];
  if (!competition) fail("NOT_FOUND", "Competition not found.");
  const count = (
    await tx.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM consumer.matchdays d JOIN consumer.rooms r ON r.id=d.room_id
    WHERE r.group_id=$1 AND d.room_id=ANY($2::uuid[])`,
      [groupId, roomIds],
    )
  ).rows[0]?.count;
  if (count !== roomIds.length)
    fail("INVALID_INPUT", "Select matchdays from this group.");
  if (replace)
    await tx.query(
      "DELETE FROM consumer.matchday_competition_rounds WHERE competition_id=$1",
      [id],
    );
  const inserted = await tx.query(
    `INSERT INTO consumer.matchday_competition_rounds(competition_id,room_id)
    SELECT $1,id FROM unnest($2::uuid[]) AS id ON CONFLICT DO NOTHING RETURNING room_id`,
    [id, roomIds],
  );
  if (!replace && inserted.rows.length) {
    const total = (
      await tx.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM consumer.matchday_competition_rounds WHERE competition_id=$1",
        [id],
      )
    ).rows[0]?.count;
    if ((total ?? 0) > 100)
      fail("INVALID_INPUT", "A competition can have up to 100 matchdays.");
    await tx.query(
      "UPDATE consumer.matchday_competitions SET version=version+1 WHERE id=$1",
      [id],
    );
  }
}
async function listCompetitions(
  tx: Tx,
  groupId: string,
): Promise<GroupCompetition[]> {
  const { rows } = await tx.query<
    Omit<GroupCompetition, "rounds"> & {
      room_id: string | null;
      room_name: string | null;
      starts_at: Date | null;
    }
  >(
    `
    SELECT c.id,c.name,c.description,c.version,d.room_id,r.name AS room_name,d.starts_at
    FROM consumer.matchday_competitions c LEFT JOIN consumer.matchday_competition_rounds cr ON cr.competition_id=c.id
    LEFT JOIN consumer.matchdays d ON d.room_id=cr.room_id LEFT JOIN consumer.rooms r ON r.id=d.room_id
    WHERE c.group_id=$1 ORDER BY c.created_at DESC,c.id,d.starts_at,d.room_id`,
    [groupId],
  );
  const byId = new Map<string, GroupCompetition>();
  for (const row of rows) {
    const value = byId.get(row.id) ?? {
      id: row.id,
      name: row.name,
      description: row.description,
      version: row.version,
      rounds: [],
    };
    if (row.room_id && row.room_name && row.starts_at)
      value.rounds.push({
        roomId: row.room_id,
        name: row.room_name,
        startsAt: iso(row.starts_at),
      });
    byId.set(row.id, value);
  }
  return [...byId.values()];
}
async function rankedPicks(
  tx: Tx,
  groupId: string,
  roomIds: string[],
  chain: StandingsChain,
) {
  return (
    await tx.query<SeasonPick>(
      `
    SELECT p.address,p.room_id AS "roomId",c.user_id AS "userId",u.display_name AS "displayName",c.side
    FROM consumer.matchday_calls c JOIN consumer.market_pools p ON p.id=c.pool_id AND p.room_id=c.room_id
    JOIN consumer.users u ON u.id=c.user_id AND u.status='active'
    JOIN consumer.memberships m ON m.group_id=p.group_id AND m.user_id=c.user_id AND m.active
    WHERE p.group_id=$1 AND p.room_id=ANY($2::uuid[]) AND p.confirmed_at IS NOT NULL
      AND p.stream_id IS NULL AND p.close_at<=now() AND p.cluster=$3 AND p.program_id=$4`,
      [groupId, roomIds, chain.cluster, chain.programId],
    )
  ).rows;
}
async function outcomeMap(chain: StandingsChain, picks: SeasonPick[]) {
  const addresses = [...new Set(picks.map((p) => p.address))];
  const states = addresses.length
    ? await chain
        .readPools(addresses)
        .catch(() => fail("UNAVAILABLE", "Couldn’t verify final results."))
    : [];
  if (states.length !== addresses.length)
    fail("UNAVAILABLE", "Couldn’t verify all final results.");
  const result = new Map<string, "yes" | "no">();
  states.forEach((state, i) => {
    if (
      state?.status === "final" &&
      (state.outcome === "yes" || state.outcome === "no")
    )
      result.set(addresses[i]!, state.outcome);
  });
  return result;
}
async function workshop(tx: Tx, groupId: string, id: string) {
  const row = (
    await tx.query<{ id: string; publishedId: string | null }>(
      'SELECT id,published_id AS "publishedId" FROM consumer.parlay_workshops WHERE id=$1 AND group_id=$2',
      [id, groupId],
    )
  ).rows[0];
  return row ?? fail("NOT_FOUND", "Parlay proposal not found.");
}
async function workshopSuggestions(tx: Tx, groupId: string, ids: string[]) {
  const { rows } = await tx.query<
    ParlayWorkshop["suggestions"][number] & { workshopId: string }
  >(
    `
    SELECT s.workshop_id AS "workshopId",p.id AS "poolId",p.question,p.criteria,p.close_at AS "closeAt",
      s.proposed_by AS "proposedBy",COALESCE(u.display_name,'Former member') AS proposer,s.leg_index AS "legIndex"
    FROM consumer.parlay_workshop_pools s JOIN consumer.market_pools p ON p.id=s.pool_id AND p.group_id=$1
    LEFT JOIN consumer.memberships m ON m.user_id=s.proposed_by AND m.group_id=p.group_id AND m.active
    LEFT JOIN consumer.users u ON u.id=m.user_id AND u.status='active'
    WHERE s.workshop_id=ANY($2::uuid[]) AND (u.id IS NOT NULL OR s.leg_index IS NOT NULL)
    ORDER BY s.leg_index NULLS LAST,p.close_at,p.id`,
    [groupId, ids],
  );
  return rows.map(({ closeAt, ...row }) => ({
    ...row,
    closeAt: iso(new Date(closeAt)),
  }));
}

export function mountMatchdayCompetitions(
  app: Hono<Env>,
  db: Database,
  chain?: StandingsChain,
) {
  app.get(matchdayRoot + "/:roomId/recap-ranks", async (c) => {
    if (!chain) return fail("UNAVAILABLE", "Season movement is unavailable.");
    const roomId = param(c, "roomId"),
      groupId = group(c);
    const picks = await db.transaction(async (tx) => {
      await authorize(tx, c, false, false);
      const selected = await day(tx, groupId, roomId);
      const start = new Date(selected.starts_at);
      const rooms = (
        await tx.query<{ room_id: string }>(
          `SELECT d.room_id FROM consumer.matchdays d JOIN consumer.rooms r ON r.id=d.room_id
        WHERE r.group_id=$1 AND d.starts_at >= $2 AND (d.starts_at,d.room_id) <= ($3,$4::uuid)`,
          [
            groupId,
            new Date(Date.UTC(start.getUTCFullYear(), 0, 1)),
            start,
            roomId,
          ],
        )
      ).rows;
      return rankedPicks(
        tx,
        groupId,
        rooms.map((r) => r.room_id),
        chain,
      );
    });
    const outcomes = await outcomeMap(chain, picks);
    const previous = new Map(
      rankSeason(
        picks.filter((p) => p.roomId !== roomId),
        outcomes,
      ).rows.map((r) => [r.userId, r.rank]),
    );
    const participants = new Set(
      picks
        .filter((p) => p.roomId === roomId && outcomes.has(p.address))
        .map((p) => p.userId),
    );
    const data: MatchdayRankMovement[] = rankSeason(picks, outcomes)
      .rows.filter((r) => participants.has(r.userId))
      .map(({ userId, displayName, rank }) => ({
        userId,
        displayName,
        rank,
        previousRank: previous.get(userId) ?? null,
      }));
    return c.json({ ok: true, data });
  });
  app.post(matchdayRoot + "/:roomId/rematch", async (c) => {
    const sourceId = param(c, "roomId"),
      groupId = group(c),
      input = matchdayInput
        .omit({ parlayIds: true })
        .strict()
        .parse(await c.req.json());
    if (Date.parse(input.startsAt) <= Date.now())
      fail("INVALID_INPUT", "Choose a future time for the rematch.");
    if (
      input.score &&
      ((input.score.provider === "football-data" &&
        input.sport !== "football") ||
        (input.score.provider === "cricketdata" && input.sport !== "cricket"))
    )
      fail("INVALID_INPUT", "Choose a score source for this sport.");
    const data = await db.transaction(async (tx) => {
      const actor = await authorize(tx, c, true);
      await rate(tx, actor, "matchday-rematch", 20);
      const source = await day(tx, groupId, sourceId);
      if (+new Date(source.starts_at) > Date.now())
        fail("CONFLICT", "Run this matchday back after it starts.");
      if (
        input.score &&
        input.score.provider === source.score_provider &&
        input.score.ref === source.score_ref
      )
        fail("INVALID_INPUT", "Choose a new fixture for the rematch.");
      const prior = (
        await tx.query<{ room_id: string }>(
          "SELECT room_id FROM consumer.matchday_rematches WHERE source_room_id=$1 AND requested_start=$2",
          [sourceId, input.startsAt],
        )
      ).rows[0];
      if (prior) return { roomId: prior.room_id };
      const roomId = randomUUID();
      await tx.query(
        "INSERT INTO consumer.rooms(id,group_id,name,description) VALUES($1,$2,$3,$4)",
        [roomId, groupId, input.name, input.description],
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
      await tx.query(
        "INSERT INTO consumer.matchday_rematches(room_id,source_room_id,requested_start) VALUES($1,$2,$3)",
        [roomId, sourceId, input.startsAt],
      );
      await tx.query(
        `INSERT INTO consumer.matchday_rematch_items(room_id,source_id,kind)
        SELECT $1::uuid,p.id,'pool' FROM consumer.market_pools p WHERE p.room_id=$2 AND p.group_id=$3 AND p.confirmed_at IS NOT NULL AND p.stream_id IS NULL
        UNION ALL SELECT $1::uuid,p.id,'parlay' FROM consumer.market_parlays p JOIN consumer.matchday_parlays mp ON mp.parlay_id=p.id
        WHERE mp.room_id=$2 AND p.group_id=$3 AND p.confirmed_at IS NOT NULL`,
        [roomId, sourceId, groupId],
      );
      return { roomId };
    });
    return c.json({ ok: true, data }, 201);
  });
  app.get(matchdayRoot + "/:roomId/rematch", async (c) => {
    const roomId = param(c, "roomId"),
      groupId = group(c);
    const data = await db.transaction(async (tx) => {
      await authorize(tx, c);
      await day(tx, groupId, roomId);
      const source = (
        await tx.query<{ sourceRoomId: string; sourceName: string }>(
          `
        SELECT r.source_room_id AS "sourceRoomId",s.name AS "sourceName"
        FROM consumer.matchday_rematches r JOIN consumer.rooms s ON s.id=r.source_room_id WHERE r.room_id=$1`,
          [roomId],
        )
      ).rows[0];
      if (!source) return null;
      const { rows: items } = await tx.query<MatchdayRematch["items"][number]>(
        `
        SELECT i.source_id AS "sourceId",i.kind,COALESCE(p.question,q.title) AS title,i.published_id AS "publishedId"
        FROM consumer.matchday_rematch_items i
        LEFT JOIN consumer.market_pools p ON i.kind='pool' AND p.id=i.source_id AND p.group_id=$2
        LEFT JOIN consumer.market_parlays q ON i.kind='parlay' AND q.id=i.source_id AND q.group_id=$2
        WHERE i.room_id=$1 AND COALESCE(p.question,q.title) IS NOT NULL ORDER BY i.kind DESC,title,i.source_id`,
        [roomId, groupId],
      );
      return { ...source, items };
    });
    return c.json({ ok: true, data });
  });
  app.patch(matchdayRoot + "/:roomId/rematch", async (c) => {
    const roomId = param(c, "roomId"),
      groupId = group(c);
    const input = z
      .object({
        sourceId: uuid,
        publishedId: uuid,
        kind: z.enum(["pool", "parlay"]),
      })
      .strict()
      .parse(await c.req.json());
    const data = await db.transaction(async (tx) => {
      const actor = await authorize(tx, c, true);
      await rate(tx, actor, "matchday-rematch-link", 60);
      const target = await day(tx, groupId, roomId);
      const item = (
        await tx.query<{ published_id: string | null }>(
          `
        SELECT published_id FROM consumer.matchday_rematch_items WHERE room_id=$1 AND source_id=$2 AND kind=$3`,
          [roomId, input.sourceId, input.kind],
        )
      ).rows[0];
      if (!item)
        return fail("NOT_FOUND", "This market is not in the rematch setup.");
      if (item.published_id === input.publishedId)
        return { id: input.publishedId };
      if (item.published_id || input.sourceId === input.publishedId)
        fail("CONFLICT", "Choose a newly published market for this rematch.");
      const found =
        input.kind === "pool"
          ? await tx.query(
              `
        SELECT id FROM consumer.market_pools WHERE id=$1 AND group_id=$2 AND room_id=$3 AND confirmed_at IS NOT NULL AND close_at<=$4`,
              [input.publishedId, groupId, roomId, target.starts_at],
            )
          : await tx.query(
              `
        SELECT id FROM consumer.market_parlays WHERE id=$1 AND group_id=$2 AND confirmed_at IS NOT NULL
        AND created_at >= (SELECT created_at FROM consumer.matchday_rematches WHERE room_id=$3) AND close_at<=$4
        AND NOT EXISTS(SELECT 1 FROM consumer.matchday_parlays WHERE parlay_id=$1 AND room_id<>$3)`,
              [input.publishedId, groupId, roomId, target.starts_at],
            );
      if (!found.rows.length)
        fail(
          "INVALID_INPUT",
          "This market is not ready to link to the rematch.",
        );
      if (
        (
          await tx.query(
            "SELECT 1 FROM consumer.matchday_rematch_items WHERE room_id=$1 AND kind=$2 AND published_id=$3",
            [roomId, input.kind, input.publishedId],
          )
        ).rows.length
      )
        fail("CONFLICT", "This market is already linked to the rematch.");
      await tx.query(
        "UPDATE consumer.matchday_rematch_items SET published_id=$4 WHERE room_id=$1 AND kind=$2 AND source_id=$3",
        [roomId, input.kind, input.sourceId, input.publishedId],
      );
      if (input.kind === "parlay")
        await tx.query(
          "INSERT INTO consumer.matchday_parlays(room_id,parlay_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
          [roomId, input.publishedId],
        );
      return { id: input.publishedId };
    });
    return c.json({ ok: true, data });
  });
  app.get(competitionRoot, async (c) => {
    const data = await db.transaction(async (tx) => {
      await authorize(tx, c);
      return listCompetitions(tx, group(c));
    });
    return c.json({ ok: true, data });
  });
  app.post(competitionRoot, async (c) => {
    const input = competitionInput.parse(await c.req.json()),
      id = randomUUID(),
      groupId = group(c);
    const data = await db.transaction(async (tx) => {
      const actor = await authorize(tx, c, true);
      await rate(tx, actor, "matchday-competition", 30);
      await tx.query(
        "INSERT INTO consumer.matchday_competitions(id,group_id,name,description) VALUES($1,$2,$3,$4)",
        [id, groupId, input.name, input.description],
      );
      await attachCompetitionRounds(tx, groupId, id, input.roomIds);
      return { id };
    });
    return c.json({ ok: true, data }, 201);
  });
  app.patch(competitionRoot + "/:id", async (c) => {
    const input = competitionInput
        .extend({ version: z.number().int().positive() })
        .parse(await c.req.json()),
      id = param(c, "id"),
      groupId = group(c);
    const data = await db.transaction(async (tx) => {
      const actor = await authorize(tx, c, true);
      await rate(tx, actor, "matchday-competition", 30);
      const changed = await tx.query(
        "UPDATE consumer.matchday_competitions SET name=$3,description=$4,version=version+1 WHERE group_id=$1 AND id=$2 AND version=$5 RETURNING id",
        [groupId, id, input.name, input.description, input.version],
      );
      if (!changed.rows.length)
        fail("CONFLICT", "This competition changed. Refresh before saving.");
      await attachCompetitionRounds(tx, groupId, id, input.roomIds, true);
      return { id };
    });
    return c.json({ ok: true, data });
  });
  app.get(competitionRoot + "/:id/standings", async (c) => {
    if (!chain)
      return fail("UNAVAILABLE", "Competition standings are unavailable.");
    const id = param(c, "id"),
      groupId = group(c);
    const picks = await db.transaction(async (tx) => {
      await authorize(tx, c);
      const selected = (await listCompetitions(tx, groupId)).find(
        (row) => row.id === id,
      );
      if (!selected) return fail("NOT_FOUND", "Competition not found.");
      return rankedPicks(
        tx,
        groupId,
        selected.rounds.map((round) => round.roomId),
        chain,
      );
    });
    const data: CompetitionStandings = rankSeason(
      picks,
      await outcomeMap(chain, picks),
    );
    return c.json({ ok: true, data });
  });

  app.get(workshopRoot, async (c) => {
    const groupId = group(c);
    const data = await db.transaction(async (tx) => {
      await authorize(tx, c);
      const { rows } = await tx.query<Omit<ParlayWorkshop, "suggestions">>(
        'SELECT id,title,published_id AS "publishedId" FROM consumer.parlay_workshops WHERE group_id=$1 ORDER BY created_at DESC,id LIMIT 50',
        [groupId],
      );
      const suggestions = await workshopSuggestions(
        tx,
        groupId,
        rows.map((w) => w.id),
      );
      return rows.map((row) => ({
        ...row,
        suggestions: suggestions
          .filter((s) => s.workshopId === row.id)
          .map(({ workshopId, ...s }) => s),
      }));
    });
    return c.json({ ok: true, data });
  });
  app.post(workshopRoot, async (c) => {
    const { title } = z
      .object({
        title: z
          .string()
          .trim()
          .min(3)
          .refine(
            (value) => Buffer.byteLength(value) <= 64,
            "Use a shorter title.",
          ),
      })
      .strict()
      .parse(await c.req.json());
    const data = await db.transaction(async (tx) => {
      const actor = await authorize(tx, c),
        id = randomUUID();
      await rate(tx, actor, "parlay-workshop", 12);
      await tx.query(
        "INSERT INTO consumer.parlay_workshops(id,group_id,title,creator_id) VALUES($1,$2,$3,$4)",
        [id, group(c), title, actor.userId],
      );
      return { id };
    });
    return c.json({ ok: true, data }, 201);
  });
  app.patch(workshopRoot + "/:id/pools", async (c) => {
    const input = z
        .object({ poolId: uuid, remove: z.boolean().default(false) })
        .strict()
        .parse(await c.req.json()),
      id = param(c, "id"),
      groupId = group(c);
    const data = await db.transaction(async (tx) => {
      const actor = await authorize(tx, c);
      await rate(tx, actor, "parlay-workshop-pool", 60);
      if ((await workshop(tx, groupId, id)).publishedId)
        fail("CONFLICT", "This proposal has already been published.");
      if (input.remove) {
        await tx.query(
          "DELETE FROM consumer.parlay_workshop_pools WHERE workshop_id=$1 AND pool_id=$2 AND proposed_by=$3",
          [id, input.poolId, actor.userId],
        );
      } else {
        const pool = (
          await tx.query<{ id: string }>(
            `
          SELECT id FROM consumer.market_pools WHERE id=$1 AND group_id=$2 AND confirmed_at IS NOT NULL AND stream_id IS NULL AND close_at>now()`,
            [input.poolId, groupId],
          )
        ).rows[0];
        if (!pool)
          fail("INVALID_INPUT", "Choose an open pool from this group.");
        if (
          (
            await tx.query(
              "SELECT 1 FROM consumer.parlay_workshop_pools WHERE workshop_id=$1 OFFSET 31 LIMIT 1",
              [id],
            )
          ).rows.length
        )
          fail("CONFLICT", "This proposal already has 32 suggestions.");
        await tx.query(
          "INSERT INTO consumer.parlay_workshop_pools(workshop_id,pool_id,proposed_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
          [id, input.poolId, actor.userId],
        );
      }
      return { id };
    });
    return c.json({ ok: true, data });
  });
  app.patch(workshopRoot + "/:id/publish", async (c) => {
    const input = z
        .object({
          parlayId: uuid,
          poolIds: ids(10).refine((list) => list.length >= 2),
        })
        .strict()
        .parse(await c.req.json()),
      id = param(c, "id"),
      groupId = group(c);
    const data = await db.transaction(async (tx) => {
      const actor = await authorize(tx, c, true);
      await rate(tx, actor, "parlay-workshop-publish", 40);
      const current = await workshop(tx, groupId, id);
      if (current.publishedId === input.parlayId) return { id: input.parlayId };
      if (current.publishedId)
        fail("CONFLICT", "This proposal has already been published.");
      const contest = (
        await tx.query<{ close_at: Date }>(
          `
        SELECT p.close_at FROM consumer.market_parlays p JOIN consumer.parlay_workshops w ON w.id=$3
        WHERE p.id=$1 AND p.group_id=$2 AND p.confirmed_at IS NOT NULL AND p.created_at>=w.created_at
        AND NOT EXISTS(SELECT 1 FROM consumer.parlay_workshops other WHERE other.published_id=p.id)`,
          [input.parlayId, groupId, id],
        )
      ).rows[0];
      if (!contest)
        return fail(
          "INVALID_INPUT",
          "Choose the parlay just published for this proposal.",
        );
      const suggestions = new Map(
        (await workshopSuggestions(tx, groupId, [id])).map((s) => [
          s.poolId,
          s,
        ]),
      );
      const { rows: legs } = await tx.query<{
        question: string;
        criteria: string;
      }>(
        "SELECT question,criteria FROM consumer.market_parlay_legs WHERE parlay_id=$1 ORDER BY idx",
        [input.parlayId],
      );
      if (
        legs.length !== input.poolIds.length ||
        !input.poolIds.every((poolId, index) => {
          const s = suggestions.get(poolId),
            leg = legs[index];
          return (
            s &&
            leg?.question === s.question.trim() &&
            leg.criteria === s.criteria.trim() &&
            +new Date(contest.close_at) <= Date.parse(s.closeAt)
          );
        })
      )
        fail(
          "INVALID_INPUT",
          "The published legs and close time must match the selected pools.",
        );
      await tx.query(
        `UPDATE consumer.parlay_workshop_pools p SET leg_index=picks.idx-1
        FROM unnest($2::uuid[]) WITH ORDINALITY AS picks(pool_id,idx)
        WHERE p.workshop_id=$1 AND p.pool_id=picks.pool_id`,
        [id, input.poolIds],
      );
      await tx.query(
        "UPDATE consumer.parlay_workshops SET published_id=$2 WHERE id=$1",
        [id, input.parlayId],
      );
      return { id: input.parlayId };
    });
    return c.json({ ok: true, data });
  });
}
