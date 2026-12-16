import type { MatchRecord, TournamentRecord } from "./tournament";
import type { MatchRatingBasis, RatingReplayHistory, RatingStateDocument } from "./rating";
import type { PublicStatisticsData, TournamentStatisticsInput } from "./statistics";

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
