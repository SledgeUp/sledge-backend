import type { GroupSeasonStanding } from "./matchdays";

export type MatchdayRematch = {
  sourceRoomId: string;
  sourceName: string;
  items: {
    sourceId: string;
    kind: "pool" | "parlay";
    title: string;
    publishedId: string | null;
  }[];
};
export type GroupCompetition = {
  id: string;
  name: string;
  description: string;
  version: number;
  rounds: { roomId: string; name: string; startsAt: string }[];
};
export type CompetitionStandings = {
  rows: GroupSeasonStanding[];
  pools: number;
  matchdays: number;
};
export type MatchdayRankMovement = {
  userId: string;
  displayName: string;
  previousRank: number | null;
  rank: number;
};
export type ParlayWorkshop = {
  id: string;
  title: string;
  publishedId: string | null;
  suggestions: {
    poolId: string;
    question: string;
    criteria: string;
    closeAt: string;
    proposedBy: string;
    proposer: string;
    legIndex: number | null;
  }[];
};
export type PilotJourney = {
  eligible: number;
  completed: number;
};
export type PilotFunnels = {
  enabled: boolean;
  activation: PilotJourney & { medianMinutes: number | null };
  funding: (PilotJourney & { unavailable: number }) | null;
  returnGroups: PilotJourney;
  returningPeople?:number;
  settlements?:PilotJourney & {medianSeconds:number|null};
};
