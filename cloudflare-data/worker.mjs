import { verifyFirebaseIdToken, assertWorkspaceAdmin, assertEnabledAccount } from "./auth.mjs";
import { validateSnapshot, buildPreviewStatistics } from "./validate.mjs";
import { assertGlobalPublisher, preparePublication, loadPublicationKey, PublicationRequestError } from "./publication-api.mjs";
import { loadPublishedRatingHistory } from "./rating-history.mjs";
import { saveAnalysisBatch, loadAnalysisKeys } from "./battle-analysis-storage.mjs";
import { migrateTournamentSnapshots } from "./migrate-tournament-snapshots.mjs";
import { prepareR2StaticMigration } from "./static-migration.mjs";
import { isLegacyPublicationFrozen, readMigrationBase, publishInitialStaticMigration, verifyInitialStaticMigration } from "./static-initial-publication.mjs";
import { loadBattleMigrationSources, loadFirestoreMigrationBatches } from "./static-battle-migration.mjs";
import { loadAdminKeyDocument } from "./static-admin-crypto.mjs";
import { loadMigrationPlayers, readStaticAdminPlayers } from "./static-player-master.mjs";
import { loadConfirmedStaticCatalog, readStaticAdminTournament, readStaticRatingHistory, readEditableStaticTournamentIds } from "./static-admin-read.mjs";
import { CoordinatorError } from "./static-publication-coordinator.mjs";
import { publishStaticBattleBatch } from "./static-battle-analysis.mjs";
import { publishStaticNotice } from "./static-notice-publication.mjs";
import { publishStaticParts, publishStaticPlayer } from "./static-master-publication.mjs";
import { loadStaticTournamentCalculation, commitStaticTournament } from "./static-tournament-publication.mjs";
import { loadStaticPlayerDraft } from "./static-player-master.mjs";
import { loadLinkedPlayerIds, readStaticPersonalScope } from "./static-personal-scope.mjs";
import { assertStaticPlayerAuthEnabled, readStaticPlayerAuth, changeReservedStaticPlayerAuth } from "./static-player-auth-api.mjs";
import { reconcileStaticUpdate } from "./static-update.mjs";
import { readStaticCodeBase, publishStaticCode, readStaticCodeReceipt, reconcileStaticCode } from "./static-code-publication.mjs";
import { publishStaticWriterSecrets } from "./static-writer-secret-publication.mjs";
import { inspectStaticAuthActivation, enableStaticAuth } from "./static-auth-activation.mjs";
import { loadStaticPublicationStatus, releaseStaticDraftReservation, reserveStaticDraft } from "./static-publication-status.mjs";
import { activePublicationReservation, readPublicationHead, PublicationBusyError, PublicationConflictError } from "./publication-store.mjs";
import { reservePublication, releasePublicationReservation } from "./publication-reservation.mjs";
import { saveTournamentProposal, readTournamentProposal } from "./tournament-proposals.mjs";
import { loadScopedPublicationInput } from "./scoped-publication.mjs";
import { stageTournamentPublication } from "./scoped-tournament-publication.mjs";
import { stageNoticePublication } from "./scoped-notice-publication.mjs";
import { stagePartAdditions } from "./scoped-parts-publication.mjs";
import { stagePlayerDisplayPublication, stagePlayerAddition, loadCommittedPlayer } from "./scoped-player-publication.mjs";
import { assertScopedDeploymentAccess, deployPublication, publicDeploymentStatus } from "./publication-deployment.mjs";

/**
 * プレビュー用Data Worker。
 * APIは認証付き、/data/*はWorkers Static Assetsから直接配信します。
 * 本番用のR2キーには一切書き込みません。
 */
function corsHeaders(request, env) {
  const origin = request.headers.get("origin") ?? "";
  const allowedOrigins = (env.ALLOWED_ORIGINS ?? "").split(",").map((value) => value.trim());
  if (!origin || !allowedOrigins.includes(origin)) {
    return {};
  }
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "authorization,content-type",
    "vary": "Origin",
  };
}

function respond(request, env, value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...corsHeaders(request, env),
    },
  });
}

/** 共通の署名検証。詳細対戦分析と管理者APIでは別々に権限確認します。 */
async function authenticateUser(request, env) {
  const header = request.headers.get("authorization") ?? "";
  const matches = /^Bearer (\S+)$/.exec(header);
  if (!matches) {
    throw new Error("Firebase IDトークンが必要です。");
  }
  const token = matches[1];
  const uid = await verifyFirebaseIdToken(token, env.FIREBASE_PROJECT_ID);
  return { uid, token };
}

async function authenticate(request, env) {
  const { uid, token } = await authenticateUser(request, env);
  const admin = await assertWorkspaceAdmin(token, env.FIREBASE_PROJECT_ID, uid);
  return { admin, token };
}

/**
 * 本番の保存処理を作る前に合成スナップショットをR2へ保存します。
 * ランダムIDの不変キーを使い、並行保存しても既存のオブジェクトを上書きしません。
 */
async function savePreview(request, env, admin) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 2 * 1024 * 1024) {
    return respond(request, env, { error: "データサイズが大きすぎます。" }, 413);
  }
  const source = await request.text();
  if (new TextEncoder().encode(source).byteLength > 2 * 1024 * 1024) {
    return respond(request, env, { error: "データサイズが大きすぎます。" }, 413);
  }
  const payload = JSON.parse(source);
  const serialized = validateSnapshot(payload);
  const id = crypto.randomUUID();
  const key = `preview/snapshots/${id}.json`;
  const record = {
    "schema-version": 1,
    "saved-by-uid": admin.uid,
    "saved-at": new Date().toISOString(),
    snapshot: JSON.parse(serialized),
  };
  await env.TOURNAMENT_R2.put(key, JSON.stringify(record), {
    httpMetadata: { contentType: "application/json" },
  });
  return respond(request, env, {
    id,
    "object-key": key,
    "tournament-id": payload.tournament["tournament-id"],
    "tournament-revision": payload.tournament.revision,
  }, 201);
}

/** 作成者またはスーパー管理者のみプレビュー原本を確認できます。 */
async function readPreview(request, env, admin, id, statisticsOnly) {
  const object = await env.TOURNAMENT_R2.get(`preview/snapshots/${id}.json`);
  if (!object) {
    return respond(request, env, { error: "プレビューデータがありません。" }, 404);
  }
  const record = await object.json();
  const canRead = admin.role === "super-admin" || record["saved-by-uid"] === admin.uid;
  if (!canRead) {
    return respond(request, env, { error: "閲覧権限がありません。" }, 403);
  }
  if (statisticsOnly) {
    // 大会専用原本は全体統計を持ちません。別版の統計を混ぜて返すことも禁止します。
    if (record.snapshot?.version === 2) {
      return respond(request, env, { error: "大会専用原本に全体統計は保存されていません。公開候補の統計を確認してください。" }, 404);
    }
    return respond(request, env, JSON.parse(buildPreviewStatistics(record.snapshot)));
  }
  return respond(request, env, record);
}

/**
 * 認証APIだけをWorkerにルーティングします。
 * 公開JSONの静的配信はWranglerのassets設定で行います。
 */
export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    const url = new URL(request.url);
    if (url.pathname === "/api/health" && request.method === "GET") {
      return respond(request, env, { status: "ok", mode: "preview" });
    }

    try {
      // 初回移行用の停止フラグは旧R2 API全体に適用します。旧サイトのFirestore書込み停止は別途必要です。
      const isNewApi = url.pathname.startsWith("/api/preview/static/") || url.pathname.startsWith("/api/preview/static-migration/");
      if (isLegacyPublicationFrozen(env) && url.pathname.startsWith("/api/preview/") && !isNewApi) {
        return respond(request, env, { error: "旧公開経路は停止しています。" }, 409);
      }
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
      const analysisPath = "/api/preview/battle-analysis/batches";
      const isAnalysis = url.pathname === analysisPath;
      const isImport = url.pathname === analysisPath + "/import";
      if (isAnalysis || isImport) {
        const { uid, token } = await authenticateUser(request, env);
        if (isImport) {
          const admin = await assertWorkspaceAdmin(token, env.FIREBASE_PROJECT_ID, uid);
          assertGlobalPublisher(admin);
        } else {
          await assertEnabledAccount(token, env.FIREBASE_PROJECT_ID, uid);
        }
        if (request.method === "POST") {
          const source = await request.text();
          if (new TextEncoder().encode(source).byteLength > 64 * 1024) return respond(request, env, { error: "詳細対戦投稿が大きすぎます。" }, 413);
          const keys = await loadAnalysisKeys(token, env.FIREBASE_PROJECT_ID);
          const batch = await saveAnalysisBatch(env.BATTLE_ANALYSIS_R2, JSON.parse(source), uid, keys, isImport);
          return respond(request, env, batch, 201);
        }
        return respond(request, env, { error: "APIが見つかりません。" }, 404);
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
      // 初回移行はスーパー管理者専用。dry-runでは実データを更新しません。
      const migrationRoute = url.pathname.startsWith("/api/preview/static-migration/");
      if (migrationRoute && request.method === "POST") {
        assertGlobalPublisher(admin);
        const input = await request.json();
        const revision = input?.["expected-revision"];
        if (!Number.isSafeInteger(revision) || revision < 1 || revision >= Number.MAX_SAFE_INTEGER) throw new PublicationRequestError("基準公開リビジョンが不正です。");
        if (url.pathname === "/api/preview/static-migration/verify") {
          return respond(request, env, await verifyInitialStaticMigration(env, admin, revision));
        }
        const publicKeys = await loadAnalysisKeys(token, env.FIREBASE_PROJECT_ID);
        const adminKeys = loadAdminKeyDocument(env, publicKeys);
        const loadMigration = sourceRevision => prepareR2StaticMigration(env.TOURNAMENT_R2, sourceRevision, publicKeys, adminKeys,
          () => loadMigrationPlayers(admin, token, env.FIREBASE_PROJECT_ID),
          () => loadBattleMigrationSources(env.BATTLE_ANALYSIS_R2, publicKeys,
            () => loadFirestoreMigrationBatches(admin, token, env.FIREBASE_PROJECT_ID)), { targetRevision: sourceRevision + 1 });
        if (url.pathname === "/api/preview/static-migration/apply") {
          return respond(request, env, await publishInitialStaticMigration(env, admin, input, loadMigration));
        }
        if (url.pathname === "/api/preview/static-migration/dry-run") {
          const active = await readMigrationBase(env, admin);
          const result = await loadMigration(revision);
          return respond(request, env, { status: "dry-run", revision, "target-revision": revision + 1,
            "expected-active": active, "source-digest": result["source-digest"], "legacy-frozen": isLegacyPublicationFrozen(env),
            "tournament-count": result["tournament-count"], "player-count": result["player-count"],
            "file-count": Object.keys(result.prepared.manifest).length, "battle-count": result["battle-count"],
            "battle-event-count": result["battle-event-count"], "battle-source-counts": result["battle-source-counts"],
            "battle-archive-present": result["battle-archive-present"], "battle-unindexed-count": result["battle-unindexed-count"],
            "ready-for-cutover": false });
        }
        return respond(request, env, { error: "移行APIが見つかりません。" }, 404);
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
      // 認証済み管理者は公開済み版の計算履歴を取得できます。
      // 保存途中の候補を公開版として誤取得しないようリビジョンを指定します。
      if (url.pathname === "/api/preview/rating-history" && request.method === "GET") {
        const rawRevision = url.searchParams.get("revision");
        const revision = Number(rawRevision);
        const isValidRevision = !!rawRevision && /^\d+$/.test(rawRevision) && Number.isSafeInteger(revision);
        if (!isValidRevision) {
          return respond(request, env, { error: "公開リビジョンが不正です。" }, 400);
        }
        const history = await loadPublishedRatingHistory(env.TOURNAMENT_R2, revision);
        return respond(request, env, history);
      }
      // 全体公開候補はスーパー管理者のみ作成できます。まだ配信は行いません。
      if (url.pathname === "/api/preview/publications" && request.method === "GET") {
        // 状態には内部キーや個人情報を含めません。通常管理者も競合を確認できます。
        const head = await readPublicationHead(env.TOURNAMENT_R2);
        return respond(request, env, {
          ...publicDeploymentStatus(head),
          // 再読込で先行ブラウザの確定前ロックを解除しないため、予約の有無だけを返します。
          "publication-reserved": !!activePublicationReservation(head),
          "published-draft-receipt": Object.hasOwn(head.record?.["published-draft-receipts"] ?? {}, admin.uid)
            ? head.record["published-draft-receipts"][admin.uid] : undefined,
          // 本人の候補だけに復旧用トークンを返します。
          ...(head.record?.["scoped-publisher-uid"] === admin.uid ? {
            "draft-token": head.record["draft-token"], "draft-target-id": head.record["draft-target-id"],
          } : {}),
        });
      }
      // 全公開対象で共通の先着予約を、ブラウザ計算・Firestore確定より前に取得します。
      if (url.pathname === "/api/preview/publications/reserve" && request.method === "POST") {
        const result = await reservePublication(env.TOURNAMENT_R2, admin.uid, await request.json());
        return respond(request, env, result);
      }
      if (url.pathname === "/api/preview/publications/release" && request.method === "POST") {
        const payload = await request.json();
        await releasePublicationReservation(env.TOURNAMENT_R2, admin.uid, payload?.token);
        return respond(request, env, { released: true });
      }
      if (url.pathname === "/api/preview/publications/migrate-snapshots" && request.method === "POST") {
        const result = await migrateTournamentSnapshots(env.TOURNAMENT_R2, admin, await request.json());
        return respond(request, env, result);
      }
      if (url.pathname === "/api/preview/publications" && request.method === "POST") {
        assertGlobalPublisher(admin);
        const source = await request.text();
        const isTooLarge = new TextEncoder().encode(source).byteLength > 2 * 1024 * 1024;
        if (isTooLarge) {
          return respond(request, env, { error: "公開リクエストが大きすぎます。" }, 413);
        }
        const result = await preparePublication(env.TOURNAMENT_R2, admin, JSON.parse(source),
          () => loadPublicationKey(token, env.FIREBASE_PROJECT_ID));
        return respond(request, env, result, 201);
      }
      // お知らせだけを確定済み候補へ統合します。実配信は従来の明示操作まで行いません。
      if (url.pathname === "/api/preview/publications/notices" && request.method === "POST") {
        assertGlobalPublisher(admin);
        const source = await request.text();
        if (new TextEncoder().encode(source).byteLength > 128 * 1024) {
          return respond(request, env, { error: "お知らせの公開リクエストが大きすぎます。" }, 413);
        }
        const result = await stageNoticePublication(env.TOURNAMENT_R2, admin, JSON.parse(source));
        return respond(request, env, result, 201);
      }
      // 純粋なパーツ追加だけを独立した公開候補へ反映します。
      if (url.pathname === "/api/preview/publications/parts/additions" && request.method === "POST") {
        assertGlobalPublisher(admin);
        const source = await request.text();
        if (new TextEncoder().encode(source).byteLength > 128 * 1024) {
          return respond(request, env, { error: "パーツの公開リクエストが大きすぎます。" }, 413);
        }
        const result = await stagePartAdditions(env.TOURNAMENT_R2, admin, JSON.parse(source));
        return respond(request, env, result, 201);
      }
      // 既存選手の表示情報だけを確定済みFirestoreマスターから公開します。
      const isPlayerDisplay = url.pathname === "/api/preview/publications/players/display";
      const isPlayerAddition = url.pathname === "/api/preview/publications/players/additions";
      if ((isPlayerDisplay || isPlayerAddition) && request.method === "POST") {
        const source = await request.text();
        if (new TextEncoder().encode(source).byteLength > 4096) {
          return respond(request, env, { error: "選手の公開リクエストが大きすぎます。" }, 413);
        }
        const stagePlayer = isPlayerAddition ? stagePlayerAddition : stagePlayerDisplayPublication;
        const result = await stagePlayer(env.TOURNAMENT_R2, admin, JSON.parse(source),
          id => loadCommittedPlayer(token, env.FIREBASE_PROJECT_ID, id));
        return respond(request, env, result, 201);
      }
      // 実配信は設定済みのプレビュー環境でのみ明示的に実行します。
      if (url.pathname === "/api/preview/publications/deploy" && request.method === "POST") {
        if (env.ENABLE_PREVIEW_DEPLOYMENT !== "true") {
          return respond(request, env, { error: "プレビュー配信は無効です。" }, 503);
        }
        const payload = await request.json();
        const isValidRevision = Number.isSafeInteger(payload?.revision) && payload.revision >= 1;
        if (!isValidRevision) {
          return respond(request, env, { error: "公開リビジョンが不正です。" }, 400);
        }
        const head = await readPublicationHead(env.TOURNAMENT_R2);
        if (head.revision !== payload.revision) throw new PublicationConflictError();
        assertScopedDeploymentAccess(admin, head);
        const status = await deployPublication(env.TOURNAMENT_R2, {
          accountId: env.CF_ACCOUNT_ID, apiToken: env.CF_API_TOKEN,
        }, payload.revision);
        const isPublished = status.status === "published";
        return respond(request, env, status, isPublished ? 200 : 503);
      }
      // 通常管理者は担当大会だけ申請し、全体計算結果を直接送信できません。
      if (url.pathname === "/api/preview/tournament-proposals" && request.method === "POST") {
        const source = await request.text();
        const isTooLarge = new TextEncoder().encode(source).byteLength > 2 * 1024 * 1024;
        if (isTooLarge) {
          return respond(request, env, { error: "大会変更申請が大きすぎます。" }, 413);
        }
        const result = await saveTournamentProposal(env.TOURNAMENT_R2, admin, JSON.parse(source));
        return respond(request, env, result, 201);
      }
      // 自分の申請をR2の配信済み原本へ統合した計算入力だけを取得します。
      const calculationMatch = /^\/api\/preview\/tournament-proposals\/([0-9a-f-]{36})\/calculation-input$/.exec(url.pathname);
      if (calculationMatch && request.method === "GET") {
        const recoveryReservationToken = url.searchParams.get("recovery-reservation-token") ?? undefined;
        const input = await loadScopedPublicationInput(env.TOURNAMENT_R2, admin, calculationMatch[1], { requireCalculationBase: true, recoveryReservationToken, compact: true, browserStatistics: true, requireNewFormat: true });
        // 内部R2参照は返さず、計算に必要な入力のみを返します。
        const { "snapshot-ids-by-tournament": _, ...calculationInput } = input;
        return respond(request, env, calculationInput);
      }
      // ブラウザ計算値を信頼し、対象大会と後続の派生レートだけを確定します。
      const commitMatch = /^\/api\/preview\/tournament-proposals\/([0-9a-f-]{36})\/commit$/.exec(url.pathname);
      if (commitMatch && request.method === "POST") {
        const source = await request.text();
        if (new TextEncoder().encode(source).byteLength > 8 * 1024 * 1024) {
          return respond(request, env, { error: "計算結果の保存サイズが大きすぎます。" }, 413);
        }
        const result = await stageTournamentPublication(env.TOURNAMENT_R2, admin, commitMatch[1], JSON.parse(source),
          () => loadPublicationKey(token, env.FIREBASE_PROJECT_ID), { requireNewFormat: true });
        return respond(request, env, result, 200);
      }
      const proposalMatch = /^\/api\/preview\/tournament-proposals\/([0-9a-f-]{36})$/.exec(url.pathname);
      if (proposalMatch && request.method === "GET") {
        const record = await readTournamentProposal(env.TOURNAMENT_R2, admin, proposalMatch[1]);
        return respond(request, env, record);
      }
      if (url.pathname === "/api/preview/snapshots" && request.method === "POST") {
        assertGlobalPublisher(admin);
        return await savePreview(request, env, admin);
      }
      const match = /^\/api\/preview\/snapshots\/([0-9a-f-]{36})(\/statistics)?$/.exec(url.pathname);
      if (match && request.method === "GET") {
        return await readPreview(request, env, admin, match[1], !!match[2]);
      }
      return respond(request, env, { error: "APIが見つかりません。" }, 404);
    } catch (error) {
      if (error instanceof PublicationBusyError) {
        return respond(request, env, { error: error.message, code: "publication-busy" }, 409);
      }
      if (error instanceof PublicationConflictError) {
        return respond(request, env, { error: error.message }, 409);
      }
      if (error instanceof PublicationRequestError || error instanceof CoordinatorError) {
        return respond(request, env, { error: error.message }, error.status);
      }
      const isSyntaxError = error instanceof SyntaxError;
      const isValidationError = error instanceof Error && (
        /不足|確認|超え|存在/.test(error.message)
      );
      const status = isSyntaxError || isValidationError ? 400 : 401;
      return respond(request, env, {
        error: isSyntaxError ? "JSONの形式が不正です。" : (error instanceof Error ? error.message : "処理に失敗しました。"),
      }, status);
    }
  },
};
