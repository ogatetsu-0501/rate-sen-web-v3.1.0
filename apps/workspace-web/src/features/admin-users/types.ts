import type { WorkspaceRole } from "@shared/types";

/** 管理者作成フォームが扱うデータです。 */
export interface AdminUserCreateDraft {
  "login-id": string;
  password: string;
  role: WorkspaceRole;
}

export interface AdminUsersViewProps {
  currentUid: string;
}
