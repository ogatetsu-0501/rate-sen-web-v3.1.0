import type { User } from "firebase/auth";
import type {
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
