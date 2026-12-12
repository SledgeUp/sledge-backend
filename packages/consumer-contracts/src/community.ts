import type { Group } from "./index";

export type CommunityGroup = Group & {
  members: number;
  activity7d: number;
  openPools: number;
  openParlays: number;
  categories: string[];
  nextMatchday: { name: string; startsAt: string } | null;
};
export type CommunityDirectory = {
  groups: CommunityGroup[];
  nextOffset: number | null;
};
export type CommunityPreview = {
  group: CommunityGroup;
  pools: {
    question: string;
    address: string;
    category: string;
    closeAt: string;
  }[];
  parlays: {
    title: string;
    address: string;
    legCount: number;
    closeAt: string;
  }[];
  matchdays: { name: string; startsAt: string; sport: string }[];
};
export type PredictionStats = {
  period: "30" | "90" | "all";
  pools: {
    total: number;
    correct: number;
    incorrect: number;
    pending: number;
    unscored: number;
    unavailable: number;
  };
  categories: { category: string; correct: number; incorrect: number }[];
  parlays: {
    total: number;
    pending: number;
    resolved: number;
    incomplete: number;
    unavailable: number;
    correctLegs: number;
    scoredLegs: number;
  };
};
export type MatchdayTemplate = {
  id: string;
  name: string;
  description: string;
  sport: "football" | "cricket" | "other";
};
