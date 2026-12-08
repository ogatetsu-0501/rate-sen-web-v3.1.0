import { STATIC_PUBLICATION_ROOT } from "../packages/shared/src/static-publication-paths.mjs";
import { corsHeaders, respond, authenticate, respondWorkerError } from "./routes/worker-http.mjs";
import { handlePublicRoutes } from "./routes/public-routes.mjs";
import { handleOperationsRoutes } from "./routes/operations-routes.mjs";
import { handleAdminRoutes } from "./routes/admin-routes.mjs";

/** 通常運用で利用するAPIだけを許可します。旧移行経路へフォールバックしません。 */
export function isStaticWorkerRoute(pathname) {
  // 完了済みのレート形式移行は認証や保存処理へ進ませません。
  if (pathname === "/api/preview/static/rating-schema") return false;
  return pathname === "/api/health" || pathname.startsWith(STATIC_PUBLICATION_ROOT + "/")
    || pathname === "/api/preview/static-migration/verify"
    || pathname === "/api/preview/static-migration/official-bootstrap";
}

// 並行稼働中は旧Firebaseを正本とし、静的配信の登録・照合・署名付き運用準備だけを許可します。
const PREVIEW_PREPARATION_POST_PATHS = new Set([
  "/api/preview/static-migration/official-bootstrap",
  "/api/preview/static-migration/verify",
  "/api/preview/static/code-update",
  "/api/preview/static/code-update/reconcile",
  "/api/preview/static/writer-secret-update",
  "/api/preview/static/auth-activation",
  "/api/preview/static/official-resync",
  "/api/preview/static/official-resync/reconcile",
]);

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    const url = new URL(request.url);
    if (url.pathname === "/api/health" && request.method === "GET") return respond(request, env, { status: "ok", mode: "preview" });
    // 旧APIは認証やストレージ接続前に停止。凍結フラグに依存して再開することもありません。
    if (!isStaticWorkerRoute(url.pathname)) {
      const retired = url.pathname.startsWith("/api/preview/");
      return respond(request, env, { error: retired ? "旧公開・移行APIは終了しました。" : "APIが見つかりません。" }, retired ? 410 : 404);
    }
    // 認証移行の有効化までは通常データの更新と公開予約を拒否します。
    // 旧Firebase側のRules・Auth・書込み経路は変更しません。
    const isPreparation = request.method === "POST" && PREVIEW_PREPARATION_POST_PATHS.has(url.pathname);
    const isRead = request.method === "GET" || request.method === "HEAD";
    const isPreviewReadOnly = env.STATIC_PLAYER_AUTH_ENABLED !== "true";
    // 認証切替後は初回登録・再同期・認証有効化の再実行を入口で拒否します。
    // 状態照合・応答喪失時のreceipt/reconcile・R2解除は引き続き利用可能です。
    const isBootstrap = url.pathname === "/api/preview/static-migration/official-bootstrap";
    const isMigrationApply = request.method === "POST"
      && (url.pathname === "/api/preview/static/official-resync"
        || url.pathname === "/api/preview/static/auth-activation");
    if (!isPreviewReadOnly && (isBootstrap || isMigrationApply)) {
      return respond(request, env, { error: "認証切替済みのため初回移行APIは終了しました。" }, 410);
    }
    if (isPreviewReadOnly && !isRead && !isPreparation) {
      return respond(request, env, { error: "並行稼働中のため、新配信先の更新はまだ有効化されていません。" }, 409);
    }
    try {
      // 公開ユーザー用の経路は従来どおり専用の認証を実施します。
      const publicResponse = await handlePublicRoutes(request, env, url);
      if (publicResponse) return publicResponse;

      // 管理者認証を通過してから運用・管理APIを実行します。
      const { admin, token } = await authenticate(request, env);
      const operationsResponse = await handleOperationsRoutes(request, env, url, admin, token);
      if (operationsResponse) return operationsResponse;
      const adminResponse = await handleAdminRoutes(request, env, url, admin, token);
      if (adminResponse) return adminResponse;
      return respond(request, env, { error: "APIが見つかりません。" }, 404);
    } catch (error) {
      return respondWorkerError(request, env, error);
    }
  },
};
