import type { PlayerRecord, WorkspaceRole } from "@shared/types";

/** 既存の選手を選び、紐づくログインアカウントへ管理者権限を付与します。 */
export interface AdminUserCreateDraft {
  "player-id": string;
  role: WorkspaceRole;
}

/** 管理者設定画面に必要な、Firestore反映済みの選手と操作者UIDです。 */
export interface AdminUsersViewProps {
  currentUid: string;
  players: PlayerRecord[];
}
