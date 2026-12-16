import type { PlayerRecord } from "./identity";
import type { NoticesData, PartsData } from "./masters";
import type { PublicPlayersData } from "./public-data";
import type { MatchRecord, RatingReplayPrefixTournament, TournamentRecord } from "./tournament";
import type { MatchRatingBasis, RatingReplayHistory, RatingStateDocument } from "./rating";
import type { PublicStatisticsData, StatisticsDeltaPlan, StatisticsTopNSettings, TournamentStatisticsInput } from "./statistics";

/** 現行計算POSTと確定POSTが同一の固定申請として送信する契約。 */
export interface StaticTournamentRequest {
  "expected-revision": number;
  "expected-tournament-revision": number;
  "draft-token": string;
  tournament: TournamentRecord;
  matches: MatchRecord[];
}

/** 正常な管理クライアントが送る計算結果。受信側の実行時検証は別。 */
export interface StaticTournamentCommitInput {
  "reservation-token"?: string;
  "recalculate-from-latest"?: boolean;
  "expected-revision": number;
  "rating-updates": {
    "tournament-id": string;
    "public-ratings": NonNullable<TournamentRecord["public-ratings"]>;
    "match-rating-basis": Record<string, MatchRatingBasis>;
    /** 管理者ブラウザが暗号化・生成した大会JSONです。 */
    "prepared-asset": string;
  }[];
  checkpoints: RatingReplayHistory["checkpoints"];
  "rating-state": RatingStateDocument;
  statistics: PublicStatisticsData;
  "statistics-mode": "full-v1" | "delta-v1";
  "statistics-input-updates": TournamentStatisticsInput[];
}

export interface StaticTournamentCommitRequest {
  proposal: StaticTournamentRequest;
  commit: StaticTournamentCommitInput;
}

/** 現行計算応答の入れ物。旧復元由来の大会原本の内部型は保証しない。 */
export interface StaticTournamentCalculationResponse<Bundle = unknown> {
  revision: number;
  proposalId: string;
  tournamentId: string;
  bundles: Bundle[];
  /** 新APIは更新対象外の原本を返さず、確定済み履歴の照合用要約を返します。 */
  "rating-prefix": RatingReplayPrefixTournament[];
  "statistics-inputs": TournamentStatisticsInput[];
  "statistics-input-mode": "browser-v1";
  "asset-format": "static-v1";
  "statistics-delta-plan"?: StatisticsDeltaPlan;
  masters: { players: PublicPlayersData; parts: PartsData; notices: NoticesData };
  settings: StatisticsTopNSettings;
  "calculation-players": Pick<PlayerRecord, "management-id" | "created-at" | "is-rating-participant">[];
  "rating-replay-history": RatingReplayHistory;
  "recalculation-start-index": number;
  "recalculated-tournament-ids": string[];
  "checkpoint-event-keys": string[];
}
