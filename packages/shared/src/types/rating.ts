import type { PublicTournamentRating } from "./tournament";

export interface RatingState {
  rating: number;
  deviation: number;
  volatility: number;
  /** 直前の参加大会の開催日。手動リセット後は未設定に戻します。 */
  "last-participated-on"?: string;
}

export interface PlayerTournamentRating {
  "management-id": string;
  before: RatingState;
  after: RatingState;
  "rating-change": number;
  "match-rating-changes"?: Record<string, number>;
  /** 試合別変動の復元に使う上限適用前の終了RDです。 */
  "contribution-deviation"?: number;
}

export interface TournamentRatingResult {
  "tournament-id": string;
  players: Record<string, PlayerTournamentRating>;
}

/** 確定済み大会・手動リセットの直後の計算状態です。 */
export interface RatingReplayCheckpoint {
  "event-key": string;
  players: Record<string, RatingState>;
}

/** スーパー管理者のリセット操作を、開催日・登録時刻の順序上に記録します。 */
export interface RatingResetEvent {
  "reset-id": string;
  "held-on": string;
  "created-at": string;
}

/** 移行済み計算を保持するための順序付きチェックポイントです。 */
export interface RatingReplayHistory {
  version: 1;
  checkpoints: RatingReplayCheckpoint[];
  resets: RatingResetEvent[];
}

export interface RatingReplayResult extends RatingCalculation {
  history: RatingReplayHistory;
  "recalculated-tournament-ids": string[];
}

export interface RatingCalculation {
  "current-states": Record<string, RatingState>;
  "tournament-results": Record<string, TournamentRatingResult>;
  "public-ratings-by-tournament": Record<string, PublicTournamentRating[]>;
  snapshots: Record<string, Record<string, RatingState>>;
}

export interface RatingStateDocument {
  version: number;
  "last-tournament-id": string;
  "updated-at": string;
  players: Record<string, RatingState>;
}

/** 大会参加者ごとの試合別レート変動復元用データです。 */
export interface MatchRatingBasis {
  "rating-before": number;
  "deviation-before": number;
  "rating-after": number;
  "contribution-deviation": number;
}
