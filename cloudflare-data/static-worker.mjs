import { assertWorkspaceAdmin, assertEnabledAccount } from "./auth.mjs";
import { assertGlobalPublisher, PublicationRequestError } from "./publication-errors.mjs";
import { loadAnalysisKeys } from "./battle-analysis-codec.mjs";
import { verifyInitialStaticMigration } from "./static-initial-publication.mjs";
import { inspectOfficialBootstrap, registerOfficialBootstrap } from "./official-bootstrap.mjs";
import { publishOfficialResync, readOfficialResyncReceipt, reconcileOfficialResync } from "./official-resync.mjs";
import { MAX_RESYNC_REQUEST_BYTES } from "./official-resync-package.mjs";
import { readStaticAdminPlayers, loadStaticPlayerDraft } from "./static-player-master.mjs";
import { CoordinatorError } from "./static-publication-coordinator.mjs";
import { corsHeaders, respond, authenticateUser, authenticate, respondWorkerError } from "./worker-http.mjs";
import { loadAdminKeyDocument } from "./static-admin-crypto.mjs";
import { loadConfirmedStaticCatalog, readStaticAdminTournament, readStaticRatingHistory, readEditableStaticTournamentIds } from "./static-admin-read.mjs";
import { publishStaticBattleBatch } from "./static-battle-analysis.mjs";
import { publishStaticNotice } from "./static-notice-publication.mjs";
import { publishStaticParts, publishStaticPlayer } from "./static-master-publication.mjs";
import { loadStaticTournamentCalculation, commitStaticTournament } from "./static-tournament-publication.mjs";
import { loadLinkedPlayerIds, readStaticPersonalScope } from "./static-personal-scope.mjs";
import { assertStaticPlayerAuthEnabled, readStaticPlayerAuth, changeReservedStaticPlayerAuth } from "./static-player-auth-api.mjs";
import { reconcileStaticUpdate } from "./static-update.mjs";
import { readStaticCodeBase, publishStaticCode, readStaticCodeReceipt, reconcileStaticCode } from "./static-code-publication.mjs";
import { publishStaticWriterSecrets } from "./static-writer-secret-publication.mjs";
import { inspectRatingSchema, migrateRatingSchema } from "./static-rating-schema-migration.mjs";
import { inspectStaticAuthActivation, enableStaticAuth } from "./static-auth-activation.mjs";
import { inspectR2Retirement, retireStaticR2 } from "./static-r2-retirement.mjs";
import { loadStaticPublicationStatus, releaseStaticDraftReservation, reserveStaticDraft } from "./static-publication-status.mjs";

/** 通常運用で利用するAPIだけを許可します。旧移行経路へフォールバックしません。 */
export function isStaticWorkerRoute(pathname) {
  return pathname === "/api/health" || pathname.startsWith("/api/preview/static/")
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
    if (isPreviewReadOnly && !isRead && !isPreparation) {
      return respond(request, env, { error: "並行稼働中のため、新配信先の更新はまだ有効化されていません。" }, 409);
    }
    try {
      // 一般利用者の対戦投稿だけを処理します。閲覧は静的JSONから直接取得します。
      // Static Assets版では投稿・配信照合だけをWorkerで処理し、読み取りは静的JSONに限定します。
      const staticBattle = url.pathname === "/api/preview/static/battle-analysis/batches";
      const staticReconcile = url.pathname === "/api/preview/static/reconcile";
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
        const source = await request.text();
        if (new TextEncoder().encode(source).byteLength > 64 * 1024) return respond(request, env, { error: "詳細対戦投稿が大きすぎます。" }, 413);
        const keys = await loadAnalysisKeys(token, env.FIREBASE_PROJECT_ID);
        const result = await publishStaticBattleBatch(env, uid, JSON.parse(source), keys);
        return respond(request, env, result.value, result.reused ? 200 : 201);
      }
      // 個人戦績・統計はログイン本人または認可済み管理者だけに表示名と対象大会IDを返します。
      if (url.pathname === "/api/preview/static/personal-scope" && request.method === "GET") {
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
          () => loadLinkedPlayerIds(token, env.FIREBASE_PROJECT_ID, uid));
        // 処理中に配信が切り替わった場合は古い認可結果を返しません。
        await loadConfirmedStaticCatalog(env, revision);
        return respond(request, env, result);
      }
      const { admin, token } = await authenticate(request, env);
      // 固定されたレート形式への一度限りの移行。任意ファイルの上書きは許可しません。
      if (url.pathname === "/api/preview/static/rating-schema" && ["GET", "POST"].includes(request.method)) {
        assertGlobalPublisher(admin);
        assertStaticPlayerAuthEnabled(env);
        const keys = loadAdminKeyDocument(env, await loadAnalysisKeys(token, env.FIREBASE_PROJECT_ID));
        if (request.method === "GET") return respond(request, env, await inspectRatingSchema(env, admin, keys));
        const source = await request.text();
        if (new TextEncoder().encode(source).byteLength > 4096) throw new PublicationRequestError("レート形式移行の入力が大きすぎます。", 413);
        return respond(request, env, await migrateRatingSchema(env, admin, JSON.parse(source), keys));
      }
      // 認証管理は確定済み選手だけを対象とし、旧公開経路へフォールバックしません。
      const playerAuth = /^\/api\/preview\/static\/players\/([a-zA-Z0-9_-]{1,128})\/auth$/.exec(url.pathname);
      if (playerAuth && ["GET", "POST"].includes(request.method)) {
        assertStaticPlayerAuthEnabled(env);
        const rawRevision = url.searchParams.get("revision");
        const revision = Number(rawRevision);
        const validRevision = !!rawRevision && /^\d+$/.test(rawRevision) && Number.isSafeInteger(revision) && revision >= 1;
        if (!validRevision) throw new PublicationRequestError("基準公開リビジョンが不正です。");
        const publicKeys = await loadAnalysisKeys(token, env.FIREBASE_PROJECT_ID);
        const keys = loadAdminKeyDocument(env, publicKeys);
        const id = playerAuth[1];
        if (request.method === "GET") {
          const catalog = await loadConfirmedStaticCatalog(env, revision);
          const result = await readStaticPlayerAuth(env, catalog, admin, keys, id);
          await loadConfirmedStaticCatalog(env, revision);
          return respond(request, env, result);
        }
        const source = await request.text();
        if (new TextEncoder().encode(source).byteLength > 4096) throw new PublicationRequestError("認証設定の入力が大きすぎます。", 413);
        const input = JSON.parse(source);
        return respond(request, env, await changeReservedStaticPlayerAuth(env, revision, admin, keys, id, input));
      }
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
        return respond(request, env, await verifyInitialStaticMigration(env, admin, revision));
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
      if (url.pathname === "/api/preview/static/status" && request.method === "GET") {
        return respond(request, env, await loadStaticPublicationStatus(env, admin));
      }
      if (url.pathname === "/api/preview/static/reserve" && request.method === "POST") {
        return respond(request, env, await reserveStaticDraft(env, admin, await request.json()));
      }
      if (url.pathname === "/api/preview/static/release" && request.method === "POST") {
        return respond(request, env, await releaseStaticDraftReservation(env, admin, await request.json()));
      }
      const isStaticCalculation = url.pathname === "/api/preview/static/tournament-calculation";
      const isStaticCommit = url.pathname === "/api/preview/static/tournament-commit";
      if ((isStaticCalculation || isStaticCommit) && request.method === "POST") {
        const input = await request.json();
        const publicKeys = await loadAnalysisKeys(token, env.FIREBASE_PROJECT_ID);
        const keys = loadAdminKeyDocument(env, publicKeys);
        const result = isStaticCalculation
          ? await loadStaticTournamentCalculation(env, admin, input, keys)
          : await commitStaticTournament(env, admin, input.proposal, input.commit, keys, publicKeys);
        return respond(request, env, result);
      }
      const staticParts = url.pathname === "/api/preview/static/parts";
      const staticPlayerAdd = url.pathname === "/api/preview/static/players/add";
      const staticPlayerDisplay = url.pathname === "/api/preview/static/players/display";
      if ((staticParts || staticPlayerAdd || staticPlayerDisplay) && request.method === "POST") {
        if (staticParts) assertGlobalPublisher(admin);
        const input = await request.json();
        const publicKeys = await loadAnalysisKeys(token, env.FIREBASE_PROJECT_ID);
        const keys = loadAdminKeyDocument(env, publicKeys);
        const result = staticParts
          ? await publishStaticParts(env, admin, input, keys)
          : await publishStaticPlayer(env, admin, input, keys,
            id => loadStaticPlayerDraft(admin, token, env.FIREBASE_PROJECT_ID, id, input["draft-token"], input["expected-revision"]), staticPlayerAdd);
        return respond(request, env, { revision: result.revision, status: "published" });
      }
      if (url.pathname === "/api/preview/static/notices" && request.method === "POST") {
        const result = await publishStaticNotice(env, admin, await request.json());
        return respond(request, env, { revision: result.revision, status: "published" });
      }
      // 新形式は専用URLでのみ取得します。未移行の場合は旧R2へフォールバックしません。
      const staticTournament = /^\/api\/preview\/static\/tournaments\/([a-zA-Z0-9_-]{1,128})$/.exec(url.pathname);
      const isStaticPlayers = url.pathname === "/api/preview/static/players";
      const isStaticHistory = url.pathname === "/api/preview/static/rating-history";
      const isStaticEditable = url.pathname === "/api/preview/static/editable-tournaments";
      if ((staticTournament || isStaticPlayers || isStaticHistory || isStaticEditable) && request.method === "GET") {
        const rawRevision = url.searchParams.get("revision");
        const revision = Number(rawRevision);
        const valid = !!rawRevision && /^\d+$/.test(rawRevision) && Number.isSafeInteger(revision) && revision >= 1;
        if (!valid) throw new PublicationRequestError("基準公開リビジョンが不正です。");
        const catalog = await loadConfirmedStaticCatalog(env, revision);
        const publicKeys = await loadAnalysisKeys(token, env.FIREBASE_PROJECT_ID);
        const keys = loadAdminKeyDocument(env, publicKeys);
        if (isStaticEditable) return respond(request, env, await readEditableStaticTournamentIds(env, catalog, admin, keys));
        if (isStaticPlayers) {
          const players = await readStaticAdminPlayers(env.STATIC_ASSETS, catalog, admin, keys);
          return respond(request, env, { revision, players });
        }
        if (isStaticHistory) return respond(request, env, await readStaticRatingHistory(env.STATIC_ASSETS, catalog, admin, keys));
        return respond(request, env, await readStaticAdminTournament(env.STATIC_ASSETS, catalog, admin, staticTournament[1], keys));
      }
      return respond(request, env, { error: "APIが見つかりません。" }, 404);
    } catch (error) {
      return respondWorkerError(request, env, error);
    }
  },
};
