import type { PartsData } from "@shared/types";
import type { BeyDefinition } from "@shared/types";
import type { BeyFeatureType } from "@public/lib/beyFeatures";
import type { PersonalTournamentData } from "@public/lib/privateTournamentData";

export type PersonalAnalyticsData = PersonalTournamentData;

export type PersonalAnalyticsFeatureType = BeyFeatureType;

export type PersonalAnalyticsRatingPreset =
  | "all"
  | "under-1400"
  | "1400-1499"
  | "1500-1599"
  | "1600-1699"
  | "1700-plus"
  | "unrated"
  | "custom";

export interface PersonalAnalyticsFilters {
  tournamentId: string;
  phase: "all" | "qualifying" | "final";
  from: string;
  to: string;
  ratingPreset: PersonalAnalyticsRatingPreset;
  ratingMin: number | null;
  ratingMax: number | null;
}

export interface PersonalAnalyticsMatch {
  tournamentId: string;
  tournamentName: string;
  heldOn: string;
  matchId: string;
  matchOrder: number;
  opponentId: string;
  ownScore: number;
  opponentScore: number;
  isWin: boolean;
  phase: "qualifying" | "final";
  opponentStartRating: number | null;
  ownBeys: BeyDefinition[];
  opponentBeys: BeyDefinition[];
}

export interface PersonalAnalyticsSummary {
  matches: number;
  wins: number;
  losses: number;
  winRate: number;
  averageOpponentRating: number | null;
  ratedMatches: number;
  pointsFor: number;
  pointsAgainst: number;
}

export interface PersonalFeatureTrend {
  key: string;
  name: string;
  type: PersonalAnalyticsFeatureType;
  source: "own" | "opponent";
  matches: number;
  wins: number;
  losses: number;
  winRate: number;
  delta: number;
}

export interface PersonalOpponentMeeting {
  tournamentId: string;
  tournamentName: string;
  heldOn: string;
  matchId: string;
  phase: "qualifying" | "final";
  ownScore: number;
  opponentScore: number;
  isWin: boolean;
  opponentStartRating: number | null;
  opponentBeys: BeyDefinition[];
}

export interface PersonalOpponentSummary {
  opponentId: string;
  matches: number;
  wins: number;
  losses: number;
  winRate: number;
  pointsFor: number;
  pointsAgainst: number;
  meetings: PersonalOpponentMeeting[];
}

export interface PersonalAnalyticsDashboardProps {
  personalData: PersonalAnalyticsData;
  parts: PartsData;
  playerNames: ReadonlyMap<string, string>;
  partNames: ReadonlyMap<string, string>;
}

export interface PersonalAnalyticsOpponentSectionProps {
  opponents: PersonalOpponentSummary[];
  playerNames: ReadonlyMap<string, string>;
  partNames: ReadonlyMap<string, string>;
}
