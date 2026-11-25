import type {
  MatchRecord,
  MatchRatingBasis,
  NoticeEntry,
  PlayerRecord,
  RatingStateDocument,
  RatingReplayHistory,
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
  /** 下書きが基準にしているCloudflare検証用公開リビジョンです。 */
  "cloudflare-preview-revision"?: number;
}

export type WorkspacePageKey = "players" | "parts" | "tournaments" | "beys" | "matches" | "export" | "notices" | "statistics" | "publish" | "admin-users";

/** 読込失敗と、正しく確認された初期状態を区別するための状態です。 */
export type WorkspaceLoadState = "loading" | "ready" | "empty" | "failed";

/** 公開データが明示的に存在しない場合だけ、初回利用として扱います。 */
export type InitialPublishedWorkspaceResult =
  | { state: "empty" }
  | {
    state: "ready";
    data: Pick<WorkspaceData, "tournaments" | "notices" | "rating-state" | "cloudflare-preview-revision">;
  };
