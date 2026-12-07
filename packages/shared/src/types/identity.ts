/** 管理画面のアクセス権限。 */
export type WorkspaceRole = "admin" | "super-admin";

/** Firebase認証と管理者ロールから確定したアクセス情報です。 */
export interface WorkspaceAccess {
  uid: string;
  role: WorkspaceRole;
}

export interface ControlUserRecord {
  enabled: boolean;
  role?: WorkspaceRole;
}

export interface PlayerRecord {
  "created-by-uid"?: string;
  "management-id": string;
  "player-name": string;
  "is-anonymous": boolean;
  "login-id": string;
  "firebase-uid": string;
  "is-active": boolean;
  "is-rating-participant": boolean;
  "is-login-enabled": boolean;
  "created-at": string;
  "updated-at": string;
}

export interface AccountRecord {
  "player-id": string;
  enabled: boolean;
  "updated-at": string;
}

export interface PrivateDataKeyDocument {
  "active-key-id": string;
  keys: Record<string, string>;
  "updated-at": string;
}

export interface PendingLoginCredential {
  "player-id": string;
  "login-id": string;
  password: string;
}
