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

/** 管理画面の接続モードを統一します。誤設定で旧Hostingの編集へ戻さないようにします。 */
export function readWorkspaceConnection(): WorkspaceConnection {
  const configuredApi = import.meta.env.VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL;
  const apiBaseUrl = configuredApi?.trim() ?? "";
  const isAuthEnabled = import.meta.env.VITE_STATIC_PLAYER_AUTH_ENABLED === "true";

  if (!configuredApi) {
    return { mode: "legacy-hosting", apiBaseUrl };
  }
  // 空白のみの接続先や認証切替前は編集コントローラーを起動しません。
  const canEdit = !!apiBaseUrl && isAuthEnabled;
  return { mode: canEdit ? "static-active" : "static-read-only", apiBaseUrl };
}
