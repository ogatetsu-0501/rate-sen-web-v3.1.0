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

/** トークン付きAPIに渡せる HTTPS オリジンだけを受け付けます。 */
function isWorkspaceApiOrigin(value: string): boolean {
  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?\/?$/i.test(value)) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/** 管理画面の接続モードを統一します。誤設定で旧Hostingの編集へ戻さないようにします。 */
export function readWorkspaceConnection(): WorkspaceConnection {
  const configuredApi = import.meta.env.VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL;
  const apiBaseUrl = configuredApi?.trim() ?? "";
  const isAuthEnabled = import.meta.env.VITE_STATIC_PLAYER_AUTH_ENABLED === "true";

  if (!configuredApi) {
    return { mode: "legacy-hosting", apiBaseUrl };
  }
  // 非空の誤設定は旧Hostingへ戻さず、読取リクエストにも渡しません。
  if (!isWorkspaceApiOrigin(apiBaseUrl)) {
    return { mode: "static-read-only", apiBaseUrl: "" };
  }
  const canEdit = isAuthEnabled;
  return { mode: canEdit ? "static-active" : "static-read-only", apiBaseUrl };
}
