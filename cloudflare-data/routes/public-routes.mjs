import { STATIC_PUBLICATION_PATHS as PATHS } from "../../packages/shared/src/static-publication-paths.mjs";
import { assertWorkspaceAdmin, assertEnabledAccount } from "../auth/auth.mjs";
import { PublicationRequestError } from "../publication/publication-errors.mjs";
import { loadAnalysisKeys } from "../battle-analysis/battle-analysis-codec.mjs";
import { loadAdminKeyDocument } from "../admin/static-admin-crypto.mjs";
import { loadConfirmedStaticCatalog } from "../admin/static-admin-read.mjs";
import { publishStaticBattleBatch } from "../battle-analysis/static-battle-analysis.mjs";
import { loadAdminLinkedPlayerIds, loadLinkedPlayerIds, readStaticPersonalScope } from "../players/static-personal-scope.mjs";
import { reconcileStaticUpdate } from "../publication/static-update.mjs";
import { readRequestTextWithLimit, respond, authenticateUser } from "./worker-http.mjs";

/** 詳細対戦投稿の受理結果から、HTTPステータスと公開応答本文を決めます。
 * @param {{reused: boolean, revision?: number, value: import("../../packages/shared/src/types/battle-submission-api.ts").BattleSubmissionReceipt}} result
 * @returns {import("../../packages/shared/src/types/battle-submission-api.ts").BattleSubmissionHttpOutcome}
 */
export function battleBatchHttpOutcome(result) {
  return { status: result.reused ? 200 : 201, body: result.value };
}

/** 一般利用者の投稿・本人スコープ・認可済み復旧を担当します。該当しなければ管理者認証へ進みます。 */
export async function handlePublicRoutes(request, env, url) {
  // 一般利用者の対戦投稿だけを処理します。閲覧は静的JSONから直接取得します。
  // Static Assets版では投稿・配信照合だけをWorkerで処理し、読み取りは静的JSONに限定します。
  const staticBattle = url.pathname === PATHS.battleBatches;
  const staticReconcile = url.pathname === PATHS.reconcile;
  if ((staticBattle || staticReconcile) && request.method === "POST") {
    const { uid, token } = await authenticateUser(request, env);
    if (staticReconcile) {
      // 管理者は従来の認可、一般利用者は有効アカウントで本人の処理だけを照合します。
      let actor;
      try { actor = await assertWorkspaceAdmin(token, env.FIREBASE_PROJECT_ID, uid); }
      catch { await assertEnabledAccount(token, env.FIREBASE_PROJECT_ID, uid); actor = { uid, role: "user" }; }
      return respond(request, env, await reconcileStaticUpdate(env, actor));
    }
    await assertEnabledAccount(token, env.FIREBASE_PROJECT_ID, uid);
    const source = await readRequestTextWithLimit(request, 64 * 1024, "詳細対戦投稿が大きすぎます。");
    const keys = await loadAnalysisKeys(token, env.FIREBASE_PROJECT_ID);
    const result = await publishStaticBattleBatch(env, uid, JSON.parse(source), keys);
    const { status, body } = battleBatchHttpOutcome(result);
    return respond(request, env, body, status);
  }
  // 個人戦績・統計はログイン本人または認可済み管理者だけに表示名と対象大会IDを返します。
  if (url.pathname === PATHS.personalScope && request.method === "GET") {
    const { uid, token } = await authenticateUser(request, env);
    let actor;
    try { actor = await assertWorkspaceAdmin(token, env.FIREBASE_PROJECT_ID, uid); }
    catch { await assertEnabledAccount(token, env.FIREBASE_PROJECT_ID, uid); actor = { uid, role: "user" }; }
    const raw = url.searchParams.get("revision");
    const revision = Number(raw);
    if (!raw || !/^\d+$/.test(raw) || !Number.isSafeInteger(revision) || revision < 1) throw new PublicationRequestError("基準公開リビジョンが不正です。");
    const catalog = await loadConfirmedStaticCatalog(env, revision);
    const publicKeys = await loadAnalysisKeys(token, env.FIREBASE_PROJECT_ID);
    const keys = loadAdminKeyDocument(env, publicKeys);
    const result = await readStaticPersonalScope(env, catalog, actor, keys,
      () => actor.role === "admin"
        ? loadAdminLinkedPlayerIds(token, env.FIREBASE_PROJECT_ID, uid)
        : loadLinkedPlayerIds(token, env.FIREBASE_PROJECT_ID, uid));
    // 処理中に配信が切り替わった場合は古い認可結果を返しません。
    await loadConfirmedStaticCatalog(env, revision);
    return respond(request, env, result);
  }
  return null;
}
