import type { User } from "firebase/auth";
import type {
  BeyDefinition,
  PartsData,
  PublicStatisticsData,
  PublicTournamentIndexEntry,
} from "@shared/types";
import type { DerivedRankingEntry } from "@public/lib/publicData";

export interface StatisticsViewerContext {
  user: User;
  parts: PartsData;
  ranking: DerivedRankingEntry[];
  tournaments: PublicTournamentIndexEntry[];
  revision?: number;
  playerNames: ReadonlyMap<string, string>;
}

export interface StatisticsViewProps {
  statistics: PublicStatisticsData;
  viewer: StatisticsViewerContext | null;
}

/** 対戦の比較集計と絞り込みで共有する型です。 */
export interface StatisticsPerspectiveMatch {
  tournamentId: string;
  heldOn: string;
  matchId: string;
  actorId: string;
  opponentId: string;
  actorStartRating: number | null;
  opponentStartRating: number | null;
  beys: BeyDefinition[];
  isWin: boolean;
  pointsFor: number;
  pointsAgainst: number;
}

export interface StatisticsComparisonSummary {
  matches: number;
  wins: number;
  losses: number;
  winRate: number;
  averagePointsFor: number;
  averagePointsAgainst: number;
  averagePointDifference: number;
}

export interface FeatureOption {
  key: string;
  name: string;
  matches: number;
}

export interface RatingRange {
  min: number | null;
  max: number | null;
  label: string;
  available: boolean;
}

/** 採用率ランキングの表示行です。 */
export interface AdoptionOverviewRow {
  key: string;
  name: string;
  adoptionRate: number;
}
