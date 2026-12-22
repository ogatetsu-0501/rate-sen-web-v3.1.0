import { OPERATION_PATHS as OP_PATHS } from "../operations/operation-paths.mjs";
import { assertGlobalPublisher, PublicationRequestError } from "../publication/publication-errors.mjs";
import { verifyConfirmedStaticAssets } from "../publication/static-asset-verification.mjs";
import { readOfficialResyncReceipt, reconcileOfficialResync } from "../operations/official-resync.mjs";
import { CoordinatorError } from "../publication/static-publication-coordinator.mjs";
import { readRequestTextWithLimit, respond } from "./worker-http.mjs";
import { readStaticCodeBase, publishStaticCode, readStaticCodeReceipt, reconcileStaticCode } from "../operations/static-code-publication.mjs";
import { publishStaticWriterSecrets } from "../operations/static-writer-secret-publication.mjs";
import { inspectStaticAuthActivation } from "../operations/static-auth-activation.mjs";
import { inspectR2Retirement, retireStaticR2 } from "../operations/static-r2-retirement.mjs";

/** 照合の版番号・UUIDだけを受け取る運用APIの共通上限。 */
async function readOperationMetadata(request) {
  return JSON.parse(await readRequestTextWithLimit(request, 4096, "運用照合の入力が大きすぎます。"));
}

/** 管理者認証後の配備・移行照合・署名付き運用操作を担当します。 */
export async function handleOperationsRoutes(request, env, url, admin) {
  // R2切離し後も全静的ファイルの照合APIは維持します。
  if (url.pathname === OP_PATHS.verify && request.method === "POST") {
    assertGlobalPublisher(admin);
    const input = await readOperationMetadata(request);
    const revision = input?.["expected-revision"];
    if (!Number.isSafeInteger(revision) || revision < 1 || revision >= Number.MAX_SAFE_INTEGER) throw new PublicationRequestError("基準公開リビジョンが不正です。");
    return respond(request, env, await verifyConfirmedStaticAssets(env, admin, revision));
  }
  if (url.pathname === OP_PATHS.officialResyncReceipt && request.method === "GET") {
    return respond(request, env, await readOfficialResyncReceipt(env, admin, url.searchParams.get("token")));
  }
  if (url.pathname === OP_PATHS.officialResyncReconcile && request.method === "POST") {
    const input = await readOperationMetadata(request);
    return respond(request, env, await reconcileOfficialResync(env, admin, input?.token));
  }
  if (url.pathname === OP_PATHS.codeUpdateReconcile && request.method === "POST") {
    const input = await readOperationMetadata(request);
    return respond(request, env, await reconcileStaticCode(env, admin, input?.token));
  }
  if (url.pathname === OP_PATHS.codeUpdateReceipt && request.method === "GET") {
    return respond(request, env, await readStaticCodeReceipt(env, admin, url.searchParams.get("token")));
  }
  if (url.pathname === OP_PATHS.codeUpdateBase && request.method === "GET") {
    return respond(request, env, await readStaticCodeBase(env, admin));
  }
  if (url.pathname === OP_PATHS.authActivation && request.method === "GET") {
    return respond(request, env, await inspectStaticAuthActivation(env, admin));
  }
  if (url.pathname === OP_PATHS.writerSecretUpdate && request.method === "POST") {
    assertGlobalPublisher(admin);
    const source = await readRequestTextWithLimit(request, 4096, "認証Secret更新の入力が大きすぎます。");
    const input = JSON.parse(source);
    try { return respond(request, env, await publishStaticWriterSecrets(env, admin, input)); }
    catch (error) {
      if (error instanceof PublicationRequestError || error instanceof CoordinatorError) throw error;
      throw new PublicationRequestError("認証Secret更新を確認できません。", 503);
    }
  }
  if (url.pathname === OP_PATHS.r2Retirement && request.method === "GET") {
    return respond(request, env, await inspectR2Retirement(env, admin));
  }
  if (url.pathname === OP_PATHS.r2Retirement && request.method === "POST") {
    assertGlobalPublisher(admin);
    const source = await readRequestTextWithLimit(request, 2 * 1024 * 1024 + 4096, "R2切離しの入力が大きすぎます。");
    const input = JSON.parse(source);
    try { return respond(request, env, await retireStaticR2(env, admin, input)); }
    catch (error) {
      if (error instanceof PublicationRequestError || error instanceof CoordinatorError) throw error;
      throw new PublicationRequestError("R2切離しの結果を確認できません。再送せず照合してください。", 503);
    }
  }
  if (url.pathname === OP_PATHS.codeUpdate && request.method === "POST") {
    assertGlobalPublisher(admin);
    const source = await readRequestTextWithLimit(request, 2 * 1024 * 1024 + 4096, "コード更新の入力が大きすぎます。");
    return respond(request, env, await publishStaticCode(env, admin, JSON.parse(source)));
  }
  return null;
}
