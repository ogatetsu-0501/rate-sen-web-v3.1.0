import type {
  MatchRecord,
  NoticeEntry,
  PlayerRecord,
  RatingStateDocument,
  TournamentRecord,
} from "@shared/types";

export interface TournamentBundle {
  tournament: TournamentRecord;
  matches: MatchRecord[];
}

/** ローカル下書きと、同時更新検出に使用する保存リビジョンです。 */
export interface WorkspaceDraftSnapshot {
  data: WorkspaceData | null;
  revision: string;
}

export interface WorkspaceData {
  players: PlayerRecord[];
  tournaments: TournamentBundle[];
  notices: NoticeEntry[];
  "rating-state": RatingStateDocument | null;
}

export type WorkspacePageKey = "players" | "parts" | "tournaments" | "beys" | "matches" | "export" | "notices" | "statistics" | "publish" | "admin-users";

/** 読込失敗と、正しく確認された初期状態を区別するための状態です。 */
export type WorkspaceLoadState = "loading" | "ready" | "empty" | "failed";

/** 公開データが明示的に存在しない場合だけ、初回利用として扱います。 */
export type InitialPublishedWorkspaceResult =
  | { state: "empty" }
  | {
    state: "ready";
    data: Pick<WorkspaceData, "tournaments" | "notices" | "rating-state">;
  };
