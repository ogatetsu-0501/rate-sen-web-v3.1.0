import type {
  NoticesData, PartsData, PublicPlayersData, PublicStatisticsData, PublicTournamentIndexData, RatingStateDocument,
} from "@shared/types";

export interface DerivedRankingEntry {
  "player-id": string;
  rating: number;
  /** 最新大会の詳細を取得できなかった場合だけ null。 */
  "rating-change": number | null;
}

export interface PublicDataBundle {
  players: PublicPlayersData;
  ranking: DerivedRankingEntry[];
  "rating-state": RatingStateDocument;
  parts: PartsData;
  tournaments: PublicTournamentIndexData;
  notices: NoticesData;
  statistics: PublicStatisticsData;
  /** 端末用。統計未公開と、一時的に取得できなかった状態を区別します。 */
  statisticsUnavailable?: true;
}

export interface PublicDataCache {
  "cached-at": number;
  data: PublicDataBundle;
}

