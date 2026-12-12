import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { z } from "zod";
import {
  ConsumerError,
  type Principal,
  type CommunityGroup,
  type CommunityDirectory,
  type CommunityPreview,
  type PredictionStats,
  type MatchdayTemplate,
} from "@vertigo/consumer-contracts";
import type { Database, Tx } from "./db";
import { attachCompetitionRounds } from "./matchday-competitions";
import { rate, socialAccess } from "./social";
import { matchdayTemplateMigration } from "./db/matchday-template-migrations";
import type {
  SolanaChain,
  ChainPool,
  ChainContest,
  ChainEntry,
} from "./markets/solana/chain";

type Env = { Variables: { actor: Principal | null } };
export type CommunityChain = Pick<SolanaChain, "cluster" | "programId"> & {
  readPools(
    addresses: string[],
  ): Promise<(Pick<ChainPool, "status" | "outcome" | "closeAt"> | null)[]>;
  readContests(
    addresses: string[],
  ): Promise<
    (Pick<
      ChainContest,
      "status" | "closeAt" | "cancelled" | "nLegs" | "resultsVoid"
    > | null)[]
  >;
  readEntryAccounts(
    addresses: string[],
  ): Promise<
    (Pick<ChainEntry, "contest" | "locked" | "scored" | "score"> | null)[]
  >;
};
const uuid = z.string().uuid();
const fail = (
  code: ConstructorParameters<typeof ConsumerError>[0],
  message: string,
): never => {
  throw new ConsumerError(code, message);
};
const actorOf = (c: { get(key: "actor"): Principal | null }) =>
  c.get("actor") ?? fail("AUTH_REQUIRED", "Sign in to continue.");
const listInput = z.object({
  q: z.string().trim().max(100).default(""),
  category: z.enum(["all", "Cricket", "Football", "Other"]).default("all"),
  sort: z.enum(["active", "upcoming", "new"]).default("active"),
  scope: z.enum(["public", "mine"]).default("public"),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
});
const pageSize = 24;
type GroupRow = CommunityGroup & {
  next_name: string | null;
  next_at: Date | null;
};
const groupColumns = `
SELECT g.id,g.name,g.description,g.visibility,g.version,own.role,
 (SELECT count(*)::int FROM consumer.memberships m JOIN consumer.users u ON u.id=m.user_id AND u.status='active'
  WHERE m.group_id=g.id AND m.active) AS members,
 (SELECT count(*)::int FROM consumer.market_receipts r JOIN consumer.market_pools p ON p.id=r.pool_id
  WHERE p.group_id=g.id AND p.cluster=$2 AND p.program_id=$3 AND p.stream_id IS NULL AND p.confirmed_at IS NOT NULL
    AND r.kind='stake' AND r.created_at>=now()-interval '7 days')
 + (SELECT count(*)::int FROM consumer.market_parlay_receipts r JOIN consumer.market_parlays p ON p.id=r.parlay_id
  WHERE p.group_id=g.id AND p.cluster=$2 AND p.program_id=$3 AND p.confirmed_at IS NOT NULL
    AND r.kind IN ('ticket','fund') AND r.created_at>=now()-interval '7 days') AS "activity7d",
 (SELECT count(*)::int FROM consumer.market_pools p WHERE p.group_id=g.id AND p.cluster=$2 AND p.program_id=$3
   AND p.stream_id IS NULL AND p.confirmed_at IS NOT NULL AND p.close_at>now()) AS "openPools",
 (SELECT count(*)::int FROM consumer.market_parlays p WHERE p.group_id=g.id AND p.cluster=$2 AND p.program_id=$3
   AND p.confirmed_at IS NOT NULL AND p.close_at>now()) AS "openParlays",
 ARRAY(SELECT DISTINCT category FROM (
   SELECT p.category FROM consumer.market_pools p WHERE p.group_id=g.id AND p.cluster=$2 AND p.program_id=$3
     AND p.stream_id IS NULL AND p.confirmed_at IS NOT NULL
   UNION SELECT CASE d.sport WHEN 'football' THEN 'Football' WHEN 'cricket' THEN 'Cricket' ELSE 'Other' END
     FROM consumer.matchdays d JOIN consumer.rooms r ON r.id=d.room_id WHERE r.group_id=g.id
 ) cats ORDER BY category) AS categories,
 upcoming.name AS next_name,upcoming.starts_at AS next_at
 FROM consumer.groups g
 LEFT JOIN consumer.memberships own ON own.group_id=g.id AND own.user_id=$1 AND own.active
 LEFT JOIN LATERAL (
   SELECT r.name,d.starts_at FROM consumer.rooms r JOIN consumer.matchdays d ON d.room_id=r.id
   WHERE r.group_id=g.id AND d.starts_at>now() ORDER BY d.starts_at,r.id LIMIT 1
 ) upcoming ON true
`;
function groupDto(row: GroupRow): CommunityGroup {
  const { next_name, next_at, ...group } = row;
  return {
    ...group,
    nextMatchday:
      next_name && next_at
        ? { name: next_name, startsAt: new Date(next_at).toISOString() }
        : null,
  };
}
const templateInput = z
  .object({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(500),
    sport: z.enum(["football", "cricket", "other"]),
  })
  .strict();
const scheduleInput = z
  .object({
    startsAt: z
      .array(z.string().datetime({ offset: true }))
      .min(1)
      .max(8),
    competitionId: z.string().uuid().optional(),
  })
  .strict();

export function mountCommunity(
  app: Hono<Env>,
  db: Database,
  chain?: CommunityChain,
) {
  const source = () =>
    chain ?? fail("UNAVAILABLE", "Market data is unavailable.");
  const args = (a: Principal | null) => [
    a?.userId ?? null,
    chain?.cluster ?? "",
    chain?.programId ?? "",
  ];
  app.get("/community/groups", async (c) => {
    const actor = c.get("actor"),
      input = listInput.parse(c.req.query());
    if (input.scope === "mine" && !actor)
      fail("AUTH_REQUIRED", "Sign in to see your groups.");
    const order =
      input.sort === "active"
        ? '"activity7d" DESC,"openPools" DESC,id'
        : input.sort === "upcoming"
          ? "next_at ASC NULLS LAST,id"
          : "created_at DESC,id";
    const rows = (
      await db.query<GroupRow>(
        `WITH directory AS (
      SELECT listing.*,g2.created_at FROM (${groupColumns}
         WHERE (CASE WHEN $4='mine' THEN own.role IS NOT NULL ELSE g.visibility='public' END)
         AND (strpos(lower(g.name),lower($5))>0 OR strpos(lower(g.description),lower($5))>0 OR $5='')
      ) listing JOIN consumer.groups g2 ON g2.id=listing.id
      )
      SELECT id,name,description,visibility,version,role,members,"activity7d","openPools","openParlays",categories,next_name,next_at
      FROM directory WHERE ($6='all' OR $6=ANY(categories)) ORDER BY ${order} LIMIT $7 OFFSET $8`,
        [
          ...args(actor),
          input.scope,
          input.q,
          input.category,
          pageSize + 1,
          input.offset,
        ],
      )
    ).rows;
    const data: CommunityDirectory = {
      groups: rows.slice(0, pageSize).map(groupDto),
      nextOffset: rows.length > pageSize ? input.offset + pageSize : null,
    };
    return c.json({ ok: true, data });
  });
  app.get("/community/groups/:id", async (c) => {
    const id = uuid.parse(c.req.param("id")),
      actor = c.get("actor");
    const row = (
      await db.query<GroupRow>(
        groupColumns +
          " WHERE g.id=$4 AND (g.visibility='public' OR own.role IS NOT NULL)",
        [...args(actor), id],
      )
    ).rows[0];
    if (!row) return fail("NOT_FOUND", "Group not found.");
    const [pools, parlays, matchdays] = await Promise.all([
      db.query<{
        question: string;
        address: string;
        category: string;
        close_at: Date;
      }>(
        `SELECT p.question,p.address,p.category,p.close_at FROM consumer.market_pools p JOIN consumer.groups g ON g.id=p.group_id
         WHERE p.group_id=$1 AND (g.visibility='public' OR EXISTS(SELECT 1 FROM consumer.memberships m WHERE m.group_id=g.id AND m.user_id=$4 AND m.active))
         AND p.cluster=$2 AND p.program_id=$3 AND p.stream_id IS NULL AND p.confirmed_at IS NOT NULL AND p.close_at>now()
         ORDER BY p.close_at,p.id LIMIT 12`,
        [
          id,
          chain?.cluster ?? "",
          chain?.programId ?? "",
          actor?.userId ?? null,
        ],
      ),
      db.query<{
        title: string;
        address: string;
        legCount: number;
        close_at: Date;
      }>(
        `SELECT p.title,p.address,p.leg_count AS "legCount",p.close_at FROM consumer.market_parlays p JOIN consumer.groups g ON g.id=p.group_id
         WHERE p.group_id=$1 AND (g.visibility='public' OR EXISTS(SELECT 1 FROM consumer.memberships m WHERE m.group_id=g.id AND m.user_id=$4 AND m.active))
         AND p.cluster=$2 AND p.program_id=$3 AND p.confirmed_at IS NOT NULL AND p.close_at>now()
         ORDER BY p.close_at,p.id LIMIT 12`,
        [
          id,
          chain?.cluster ?? "",
          chain?.programId ?? "",
          actor?.userId ?? null,
        ],
      ),
      db.query<{ name: string; startsAt: Date; sport: string }>(
        `SELECT r.name,d.starts_at AS "startsAt",d.sport FROM consumer.rooms r JOIN consumer.matchdays d ON d.room_id=r.id JOIN consumer.groups g ON g.id=r.group_id
      WHERE r.group_id=$1 AND (g.visibility='public' OR EXISTS(SELECT 1 FROM consumer.memberships m WHERE m.group_id=g.id AND m.user_id=$2 AND m.active))
      AND d.starts_at>now() ORDER BY d.starts_at,r.id LIMIT 8`,
        [id, actor?.userId ?? null],
      ),
    ]);
    const now = Date.now() / 1000;
    const [poolStates, contestStates] = await Promise.all([
      pools.rows.length
        ? source().readPools(pools.rows.map((p) => p.address))
        : [],
      parlays.rows.length
        ? source().readContests(parlays.rows.map((p) => p.address))
        : [],
    ]);
    const data: CommunityPreview = {
      group: groupDto(row),
      pools: pools.rows.flatMap((p, i) =>
        poolStates[i]?.status === "open" && poolStates[i]!.closeAt > now
          ? [
              {
                question: p.question,
                address: p.address,
                category: p.category,
                closeAt: new Date(poolStates[i]!.closeAt * 1000).toISOString(),
              },
            ]
          : [],
      ),
      parlays: parlays.rows.flatMap((p, i) =>
        contestStates[i]?.status === "open" && contestStates[i]!.closeAt > now
          ? [
              {
                title: p.title,
                address: p.address,
                legCount: p.legCount,
                closeAt: new Date(
                  contestStates[i]!.closeAt * 1000,
                ).toISOString(),
              },
            ]
          : [],
      ),
      matchdays: matchdays.rows.map((d) => ({
        ...d,
        startsAt: new Date(d.startsAt).toISOString(),
      })),
    };
    return c.json({ ok: true, data });
  });
  app.get("/account/prediction-stats", async (c) => {
    const actor = actorOf(c),
      s = source();
    const period = z
      .enum(["30", "90", "all"])
      .parse(c.req.query("period") ?? "all");
    const cutoff =
      period === "all"
        ? null
        : new Date(Date.now() - Number(period) * 86400000);
    const [poolRows, parlayRows] = await Promise.all([
      db.query<{
        address: string;
        category: string;
        side: "yes" | "no";
        sides: number;
      }>(
        `
        SELECT p.address,p.category,min(r.side) AS side,count(DISTINCT r.side)::int AS sides
        FROM consumer.market_receipts r JOIN consumer.market_pools p ON p.id=r.pool_id
        WHERE r.user_id=$1 AND p.cluster=$2 AND p.program_id=$3 AND r.kind='stake' AND r.amount>0 AND r.side IS NOT NULL
        GROUP BY p.address,p.category HAVING ($4::timestamptz IS NULL OR max(r.created_at)>=$4)`,
        [actor.userId, s.cluster, s.programId, cutoff],
      ),
      db.query<{ address: string; entry: string }>(
        `
        SELECT p.address,r.entry FROM consumer.market_parlay_receipts r JOIN consumer.market_parlays p ON p.id=r.parlay_id
        WHERE r.user_id=$1 AND p.cluster=$2 AND p.program_id=$3 AND r.kind IN ('ticket','fund') AND r.amount>0 AND r.entry IS NOT NULL
        GROUP BY p.address,r.entry HAVING ($4::timestamptz IS NULL OR max(r.created_at)>=$4)`,
        [actor.userId, s.cluster, s.programId, cutoff],
      ),
    ]);
    const contests = [...new Set(parlayRows.rows.map((r) => r.address))];
    const [pools, entries, states] = await Promise.all([
      s.readPools(poolRows.rows.map((r) => r.address)),
      s.readEntryAccounts(parlayRows.rows.map((r) => r.entry)),
      s.readContests(contests),
    ]);
    const byContest = new Map(contests.map((a, i) => [a, states[i]]));
    const data: PredictionStats = {
      period,
      pools: {
        total: poolRows.rows.length,
        correct: 0,
        incorrect: 0,
        pending: 0,
        unscored: 0,
        unavailable: 0,
      },
      categories: [],
      parlays: {
        total: parlayRows.rows.length,
        pending: 0,
        resolved: 0,
        incomplete: 0,
        unavailable: 0,
        correctLegs: 0,
        scoredLegs: 0,
      },
    };
    const categories = new Map<string, PredictionStats["categories"][number]>();
    poolRows.rows.forEach((row, i) => {
      const state = pools[i];
      if (!state) {
        data.pools.unavailable++;
        return;
      }
      if (state.status !== "final") {
        data.pools.pending++;
        return;
      }
      if (row.sides !== 1 || !["yes", "no"].includes(state.outcome)) {
        data.pools.unscored++;
        return;
      }
      const key = row.side === state.outcome ? "correct" : "incorrect";
      data.pools[key]++;
      const category = categories.get(row.category) ?? {
        category: row.category,
        correct: 0,
        incorrect: 0,
      };
      category[key]++;
      categories.set(row.category, category);
    });
    data.categories = [...categories.values()].sort((a, b) =>
      a.category.localeCompare(b.category),
    );
    parlayRows.rows.forEach((row, i) => {
      const entry = entries[i],
        contest = byContest.get(row.address);
      if (!entry || !contest || entry.contest !== row.address) {
        data.parlays.unavailable++;
        return;
      }
      if (contest.status !== "final") {
        data.parlays.pending++;
        return;
      }
      if (!entry.locked || contest.cancelled) {
        data.parlays.incomplete++;
        return;
      }
      if (!entry.scored) {
        data.parlays.pending++;
        return;
      }
      data.parlays.resolved++;
      const nonVoid = Array.from({ length: contest.nLegs }, (_, k) => k).filter(
        (k) => Math.floor(contest.resultsVoid / 2 ** k) % 2 === 0,
      ).length;
      data.parlays.scoredLegs += nonVoid;
      data.parlays.correctLegs += Math.min(entry.score, nonVoid);
    });
    return c.json({ ok: true, data });
  });

  const templates = "/groups/:groupId/matchday-templates";
  const ready = async (tx: Tx) => {
    if (
      !(
        await tx.query("SELECT id FROM consumer.migrations WHERE id=$1", [
          matchdayTemplateMigration.id,
        ])
      ).rows.length
    )
      fail("UNAVAILABLE", "Matchday templates are being enabled.");
  };
  const host = async (tx: Tx, a: Principal, g: string) => {
    await socialAccess.authorize(tx, a, "market.publish", g);
    await ready(tx);
  };
  app.get(templates, async (c) => {
    const a = actorOf(c),
      g = uuid.parse(c.req.param("groupId"));
    const data = await db.transaction(async (tx) => {
      await host(tx, a, g);
      return (
        await tx.query<MatchdayTemplate>(
          "SELECT id,name,description,sport FROM consumer.matchday_templates WHERE group_id=$1 ORDER BY created_at DESC,id",
          [g],
        )
      ).rows;
    });
    return c.json({ ok: true, data });
  });
  app.post(templates, async (c) => {
    const a = actorOf(c),
      g = uuid.parse(c.req.param("groupId")),
      input = templateInput.parse(await c.req.json());
    const data = await db.transaction(async (tx) => {
      await host(tx, a, g);
      await rate(tx, a, "matchday-template", 30);
      const existing = (
        await tx.query<MatchdayTemplate>(
          "SELECT id,name,description,sport FROM consumer.matchday_templates WHERE group_id=$1 AND name=$2",
          [g, input.name],
        )
      ).rows[0];
      if (existing)
        return fail("CONFLICT", "A template with that name already exists.");
      const id = randomUUID();
      await tx.query(
        "INSERT INTO consumer.matchday_templates(id,group_id,name,description,sport,created_by) VALUES($1,$2,$3,$4,$5,$6)",
        [id, g, input.name, input.description, input.sport, a.userId],
      );
      return { id, ...input };
    });
    return c.json({ ok: true, data }, 201);
  });
  // POST keeps the existing origin-guard/CORS write contract.
  app.post(templates + "/:id/delete", async (c) => {
    const a = actorOf(c),
      g = uuid.parse(c.req.param("groupId")),
      id = uuid.parse(c.req.param("id"));
    const data = await db.transaction(async (tx) => {
      await host(tx, a, g);
      await rate(tx, a, "matchday-template", 30);
      const deleted = await tx.query(
        "DELETE FROM consumer.matchday_templates WHERE group_id=$1 AND id=$2 RETURNING id",
        [g, id],
      );
      if (!deleted.rows.length) fail("NOT_FOUND", "Template not found.");
      return { id };
    });
    return c.json({ ok: true, data });
  });
  app.post(templates + "/:id/schedule", async (c) => {
    const a = actorOf(c),
      g = uuid.parse(c.req.param("groupId")),
      id = uuid.parse(c.req.param("id")),
      input = scheduleInput.parse(await c.req.json());
    const times = input.startsAt.map((t) => new Date(t));
    if (
      new Set(times.map((t) => t.getTime())).size !== times.length ||
      times.some(
        (t) =>
          t.getTime() <= Date.now() ||
          t.getTime() > Date.now() + 366 * 86400000,
      )
    )
      fail("INVALID_INPUT", "Choose distinct future dates within a year.");
    const data = await db.transaction(async (tx) => {
      await host(tx, a, g);
      await rate(tx, a, "matchday-template-schedule", 30);
      const template = (
        await tx.query<MatchdayTemplate>(
          "SELECT id,name,description,sport FROM consumer.matchday_templates WHERE id=$1 AND group_id=$2",
          [id, g],
        )
      ).rows[0];
      if (!template) return fail("NOT_FOUND", "Template not found.");
      const rooms: string[] = [];
      for (const time of times) {
        // Same group parent lock serializes scheduling with normal matchday creation.
        const existing = (
          await tx.query<{
            room_id: string;
            description: string;
            sport: string;
          }>(
            `SELECT d.room_id,r.description,d.sport FROM consumer.matchdays d JOIN consumer.rooms r ON r.id=d.room_id
          WHERE r.group_id=$1 AND r.name=$2 AND d.starts_at=$3 ORDER BY d.room_id LIMIT 1`,
            [g, template.name, time],
          )
        ).rows[0];
        if (existing) {
          if (
            existing.description !== template.description ||
            existing.sport !== template.sport
          )
            fail(
              "CONFLICT",
              "A different matchday already uses that name and time.",
            );
          rooms.push(existing.room_id);
          continue;
        }
        const roomId = randomUUID();
        await tx.query(
          "INSERT INTO consumer.rooms(id,group_id,name,description) VALUES($1,$2,$3,$4)",
          [roomId, g, template.name, template.description],
        );
        await tx.query(
          "INSERT INTO consumer.matchdays(room_id,sport,starts_at) VALUES($1,$2,$3)",
          [roomId, template.sport, time],
        );
        rooms.push(roomId);
      }
      if (input.competitionId) {
        await attachCompetitionRounds(tx, g, input.competitionId, rooms);
      }
      return { roomIds: rooms };
    });
    return c.json({ ok: true, data }, 201);
  });
}
