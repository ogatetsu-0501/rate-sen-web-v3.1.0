import type { User } from "firebase/auth";
import type {
  BeyDefinition,
  MonthlyTournamentEntry,
  MonthlyTournamentPrivateEntry,
  PublicTournamentIndexEntry,
} from "@shared/types";
import type {
  DerivedRankingEntry,
  PublicDataBundle,
} from "@public/lib/publicData";

export interface PersonalResultsViewProps {
  firebaseError: string;
  publicData: PublicDataBundle;
  user: User | null;
}

export interface LoadedTournamentData {
  index: PublicTournamentIndexEntry;
  publicData: MonthlyTournamentEntry;
  privateData: MonthlyTournamentPrivateEntry;
}

export interface LoadedPersonalData {
  playerId: string;
  tournaments: LoadedTournamentData[];
}

export interface PersonalMatchRow {
  tournamentId: string;
  heldOn: string;
  matchId: string;
  matchOrder: number;
  opponentId: string;
  ownScore: number;
  opponentScore: number;
  isWin: boolean;
  phase: "qualifying" | "final";
  phaseLabel: string;
}

export interface PersonalRecordSummary {
  matches: number;
  wins: number;
  losses: number;
  "win-rate": number;
}

export interface PersonalMatchSummary extends PersonalRecordSummary {
  qualifying: PersonalRecordSummary;
  final: PersonalRecordSummary;
  recent: PersonalRecordSummary;
  "points-for": number;
  "points-against": number;
  "point-difference": number;
}

export interface PersonalStanding {
  rank: number;
  rating: number;
  "rating-change": number;
}

export interface PersonalRatingHistoryRow {
  tournamentId: string;
  tournamentName: string;
  heldOn: string;
  rating: number;
  ratingChange: number;
  placement: number | null;
}

export interface PersonalPartUsageRow {
  partId: string;
  count: number;
  rate: number;
}

export interface PersonalOverview {
  standing: PersonalStanding | null;
  "peak-rating": number | null;
  "tournament-count": number;
}

export type PersonalAnalyticsFeatureType =
  | "blade"
  | "blade-ratchet"
  | "blade-bit"
  | "blade-ratchet-bit"
  | "ratchet"
  | "bit";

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

export type PersonalRankingEntry = DerivedRankingEntry;
