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

/** 旧Hosting、移行中の閲覧専用、現行Static Assetsを明示的に区別します。 */
export type WorkspaceConnection = WorkspaceEditingConnection | {
  mode: "static-read-only";
  apiBaseUrl: string;
};

/** 閲覧専用は編集画面の引数に渡しません。 */
export interface WorkspaceEditingConnection {
  mode: "legacy-hosting" | "static-active";
  apiBaseUrl: string;
}
