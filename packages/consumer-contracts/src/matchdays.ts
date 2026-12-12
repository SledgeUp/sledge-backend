import { z } from "zod";

export const matchdayInput = z
  .object({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(500),
    sport: z.enum(["football", "cricket", "other"]),
    startsAt: z.string().datetime({ offset: true }),
    score: z
      .union([
        z
          .object({
            provider: z.literal("football-data"),
            ref: z.string().regex(/^[1-9][0-9]{0,8}$/),
          })
          .strict(),
        z
          .object({
            provider: z.literal("cricketdata"),
            ref: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
          })
          .strict(),
      ])
      .nullable(),
    parlayIds: z.array(z.string().uuid()).max(20),
  })
  .strict();
export type MatchdayInput = z.infer<typeof matchdayInput>;
export type Matchday = MatchdayInput & {
  roomId: string;
  version: number;
  poolIds: string[];
};
export type MatchdayCall = {
  poolId: string;
  userId: string;
  displayName: string;
  side: "yes" | "no";
};
export type MatchdayScore = {
  title: string;
  scoreline: string | null;
  status: string;
  source: string;
  updatedAt: string;
};

export type MatchdayCalls = {
  shared: MatchdayCall[];
  eligible: { poolId: string; side: "yes" | "no" }[];
};

export type GroupSeasonStanding = {
  rank: number;
  userId: string;
  displayName: string;
  correct: number;
  settled: number;
};
export type GroupSeasonStandings = {
  season: number;
  seasons: number[];
  matchdays: number;
  pools: number;
  rows: GroupSeasonStanding[];
};
