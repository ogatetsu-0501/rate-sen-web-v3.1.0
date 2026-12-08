import { assertGlobalPublisher, PublicationRequestError } from "../publication/publication-errors.mjs";
import { loadAnalysisKeys } from "../battle-analysis/battle-analysis-codec.mjs";
import { verifyConfirmedStaticAssets } from "../publication/static-asset-verification.mjs";
import { inspectOfficialBootstrap, registerOfficialBootstrap } from "../operations/official-bootstrap.mjs";
import { publishOfficialResync, readOfficialResyncReceipt, reconcileOfficialResync } from "../operations/official-resync.mjs";
import { MAX_RESYNC_REQUEST_BYTES } from "../operations/official-resync-package.mjs";
import { CoordinatorError } from "../publication/static-publication-coordinator.mjs";
import { respond } from "./worker-http.mjs";
import { loadAdminKeyDocument } from "../admin/static-admin-crypto.mjs";
import { readStaticCodeBase, publishStaticCode, readStaticCodeReceipt, reconcileStaticCode } from "../operations/static-code-publication.mjs";
import { publishStaticWriterSecrets } from "../operations/static-writer-secret-publication.mjs";
import { inspectStaticAuthActivation, enableStaticAuth } from "../operations/static-auth-activation.mjs";
import { inspectR2Retirement, retireStaticR2 } from "../operations/static-r2-retirement.mjs";

/** 管理者認証後の配備・移行照合・署名付き運用操作を担当します。 */
export async function handleOperationsRoutes(request, env, url, admin, token) {
  // ローカルで準備した正式Firebase初回版の登録。既存状態の上書きは不可。
  if (url.pathname === "/api/preview/static-migration/official-bootstrap" && ["GET", "POST"].includes(request.method)) {
    assertGlobalPublisher(admin);
    const keys = loadAdminKeyDocument(env, await loadAnalysisKeys(token, env.FIREBASE_PROJECT_ID));
    if (request.method === "GET") return respond(request, env, await inspectOfficialBootstrap(env, admin, keys));
    const source = await request.text();
    if (new TextEncoder().encode(source).byteLength > 4096) throw new PublicationRequestError("初回登録の入力が大きすぎます。", 413);
    return respond(request, env, await registerOfficialBootstrap(env, admin, JSON.parse(source), keys));
  }
  // R2切離し後も全静的ファイルの照合APIは維持します。
  if (url.pathname === "/api/preview/static-migration/verify" && request.method === "POST") {
    assertGlobalPublisher(admin);
    const input = await request.json();
    const revision = input?.["expected-revision"];
    if (!Number.isSafeInteger(revision) || revision < 1 || revision >= Number.MAX_SAFE_INTEGER) throw new PublicationRequestError("基準公開リビジョンが不正です。");
    return respond(request, env, await verifyConfirmedStaticAssets(env, admin, revision));
  }
  // 正式版の再同期は署名済み運用者のみ。通常の投稿・公開は引き続き停止します。
  if (url.pathname === "/api/preview/static/official-resync" && request.method === "POST") {
    assertGlobalPublisher(admin);
    const source = await request.text();
    if (new TextEncoder().encode(source).byteLength > MAX_RESYNC_REQUEST_BYTES) throw new PublicationRequestError("同期候補が上限を超えています。", 413);
    return respond(request, env, await publishOfficialResync(env, admin, JSON.parse(source)));
  }
  if (url.pathname === "/api/preview/static/official-resync/receipt" && request.method === "GET") {
    return respond(request, env, await readOfficialResyncReceipt(env, admin, url.searchParams.get("token")));
  }
  if (url.pathname === "/api/preview/static/official-resync/reconcile" && request.method === "POST") {
    const input = await request.json();
    return respond(request, env, await reconcileOfficialResync(env, admin, input?.token));
  }
  if (url.pathname === "/api/preview/static/code-update/reconcile" && request.method === "POST") {
    const input = await request.json();
    return respond(request, env, await reconcileStaticCode(env, admin, input?.token));
  }
  if (url.pathname === "/api/preview/static/code-update/receipt" && request.method === "GET") {
    return respond(request, env, await readStaticCodeReceipt(env, admin, url.searchParams.get("token")));
  }
  if (url.pathname === "/api/preview/static/code-update/base" && request.method === "GET") {
    return respond(request, env, await readStaticCodeBase(env, admin));
  }
  if (url.pathname === "/api/preview/static/auth-activation" && request.method === "GET") {
    return respond(request, env, await inspectStaticAuthActivation(env, admin));
  }
  if (url.pathname === "/api/preview/static/auth-activation" && request.method === "POST") {
    assertGlobalPublisher(admin);
    const source = await request.text();
    if (new TextEncoder().encode(source).byteLength > 4096) throw new PublicationRequestError("認証有効化の入力が大きすぎます。", 413);
    try { return respond(request, env, await enableStaticAuth(env, admin, JSON.parse(source))); }
    catch (error) {
      if (error instanceof PublicationRequestError || error instanceof CoordinatorError) throw error;
      throw new PublicationRequestError("認証機能の有効化を確認できません。", 503);
    }
  }
  if (url.pathname === "/api/preview/static/writer-secret-update" && request.method === "POST") {
    assertGlobalPublisher(admin);
    const source = await request.text();
    if (new TextEncoder().encode(source).byteLength > 4096) throw new PublicationRequestError("認証Secret更新の入力が大きすぎます。", 413);
    try { return respond(request, env, await publishStaticWriterSecrets(env, admin, JSON.parse(source))); }
    catch (error) {
      if (error instanceof PublicationRequestError || error instanceof CoordinatorError) throw error;
      throw new PublicationRequestError("認証Secret更新を確認できません。", 503);
    }
  }
  if (url.pathname === "/api/preview/static/r2-retirement" && request.method === "GET") {
    return respond(request, env, await inspectR2Retirement(env, admin));
  }
  if (url.pathname === "/api/preview/static/r2-retirement" && request.method === "POST") {
    assertGlobalPublisher(admin);
    const source = await request.text();
    if (new TextEncoder().encode(source).byteLength > 2 * 1024 * 1024 + 4096) throw new PublicationRequestError("R2切離しの入力が大きすぎます。", 413);
    try { return respond(request, env, await retireStaticR2(env, admin, JSON.parse(source))); }
    catch (error) {
      if (error instanceof PublicationRequestError || error instanceof CoordinatorError) throw error;
      throw new PublicationRequestError("R2切離しの結果を確認できません。再送せず照合してください。", 503);
    }
  }
  if (url.pathname === "/api/preview/static/code-update" && request.method === "POST") {
    assertGlobalPublisher(admin);
    const source = await request.text();
    if (new TextEncoder().encode(source).byteLength > 2 * 1024 * 1024 + 4096) return respond(request, env, { error: "コード更新の入力が大きすぎます。" }, 413);
    return respond(request, env, await publishStaticCode(env, admin, JSON.parse(source)));
  }
  return null;
}
