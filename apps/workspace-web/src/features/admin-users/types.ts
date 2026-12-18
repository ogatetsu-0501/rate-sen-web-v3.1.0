import type { PlayerRecord, WorkspaceRole } from "@shared/types";

/** 管理者一覧には、発行元選手IDも合わせて保持します。 */
export interface AdminUserSummary {
  uid: string;
  "login-id": string;
  "player-id": string;
  role: WorkspaceRole;
  enabled: boolean;
}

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

/** Firestore認証原本。表示名などは参照しません。 */
export interface AdminAuthDocument {
  id: string;
  data: Record<string, unknown>;
}

export interface AdminAuthJoinInput {
  players: PlayerRecord[];
  links: AdminAuthDocument[];
  accounts: AdminAuthDocument[];
}
