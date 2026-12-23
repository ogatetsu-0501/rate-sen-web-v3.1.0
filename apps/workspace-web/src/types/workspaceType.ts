import type {
  MatchRecord,
  MatchRatingBasis,
  NoticeEntry,
  PlayerRecord,
  RatingStateDocument,
  RatingReplayHistory,
  RatingReplayPrefixTournament,
  TournamentRecord,
} from "@shared/types";

export interface TournamentBundle {
  tournament: TournamentRecord;
  matches: MatchRecord[];
  /** 共通レート計算から導出する試合別変動です。 */
  "match-rating-basis"?: Record<string, MatchRatingBasis>;
  "rating-changes-by-match"?: Record<string, Record<string, number>>;
}

export interface WorkspaceData {
  players: PlayerRecord[];
  tournaments: TournamentBundle[];
  notices: NoticeEntry[];
  "rating-state": RatingStateDocument | null;
  /** 保存済みの大会終了時レートと手動リセット履歴です。 */
  "rating-replay-history"?: RatingReplayHistory;
  /** 公開計算専用。履歴と照合する更新対象外大会の要約です。 */
  "rating-replay-prefix"?: RatingReplayPrefixTournament[];
  /** 下書きが基準にしているCloudflare検証用公開リビジョンです。 */
  "cloudflare-preview-revision"?: number;
  /** 削除済み数値IDを再採番しないための確定基準。 */
  "player-id-floor"?: number;
}

/** 読込失敗と、正しく確認された初期状態を区別するための状態です。 */
export type WorkspaceLoadState = "loading" | "reflecting" | "ready" | "empty" | "failed";
