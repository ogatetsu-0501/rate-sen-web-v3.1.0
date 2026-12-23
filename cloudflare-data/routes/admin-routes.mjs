import { STATIC_PUBLICATION_PATHS as PATHS } from "../../packages/shared/src/static-publication-paths.mjs";
import { assertGlobalPublisher, PublicationRequestError, PublicationConflictError, legacyWorkerErrorStatus } from "../publication/publication-errors.mjs";
import { loadAnalysisKeys } from "../battle-analysis/battle-analysis-codec.mjs";
import { readStaticAdminPlayers, loadStaticPlayerDraft } from "../players/static-player-master.mjs";
import { readRequestTextWithLimit, respond } from "./worker-http.mjs";
import { loadAdminKeyDocument } from "../admin/static-admin-crypto.mjs";
import { loadConfirmedStaticCatalog, readStaticAdminTournament, readStaticRatingHistory, readEditableStaticTournamentIds } from "../admin/static-admin-read.mjs";
import { CoordinatorError } from "../publication/static-publication-coordinator.mjs";
import { publishStaticNotice } from "../notices/static-notice-publication.mjs";
import { publishStaticParts, publishStaticPlayer, deleteStaticPlayer } from "../masters/static-master-publication.mjs";
import { loadStaticTournamentCalculation, commitStaticTournament } from "../tournaments/static-tournament-publication.mjs";
import { assertStaticPlayerAuthEnabled, readStaticPlayerAuth, changeReservedStaticPlayerAuth } from "../auth/static-player-auth-api.mjs";
import { loadStaticPublicationStatus, releaseStaticDraftReservation, reserveStaticDraft } from "../publication/static-publication-status.mjs";

/** 管理APIでは、公開版を10進数の正の安全な整数として扱います。 */
function readPublishedRevision(url) {
  const raw = url.searchParams.get("revision");
  const revision = Number(raw);
  if (!raw || !/^\d+$/.test(raw) || !Number.isSafeInteger(revision) || revision < 1) {
    throw new PublicationRequestError("基準公開リビジョンが不正です。");
  }
  return revision;
}

/** 管理GETと大会処理の鍵読取で内部文言を除き、既知の業務案内は維持します。 */
async function loadAdminPreparationKeys(token, projectId, message = "管理データの読み取り準備に失敗しました。") {
  try {
    return await loadAnalysisKeys(token, projectId);
  } catch (error) {
    if (!(error instanceof Error) || error instanceof SyntaxError || error instanceof PublicationRequestError || error instanceof PublicationConflictError || error instanceof CoordinatorError) throw error;
    throw new PublicationRequestError(message, legacyWorkerErrorStatus(error));
  }
}

/** 予約・解除・選手の独立公開は版番号・UUID・選手IDだけ。下書き本体や履歴の送信には適用しない。 */
async function readPublicationMetadata(request) {
  const source = await readRequestTextWithLimit(request, 4096, "公開手続きの入力が大きすぎます。");
  return JSON.parse(source);
}

/** 認証済み管理者の選手認証・大会/マスター公開・データ照会を担当します。 */
export async function handleAdminRoutes(request, env, url, admin, token) {
  // 認証管理は確定済み選手だけを対象とし、旧公開経路へフォールバックしません。
  const playerAuth = url.pathname.startsWith(PATHS.playerPrefix)
    ? /^([a-zA-Z0-9_-]{1,128})\/auth$/.exec(url.pathname.slice(PATHS.playerPrefix.length))
    : null;
  if (playerAuth && ["GET", "POST"].includes(request.method)) {
    assertStaticPlayerAuthEnabled(env);
    const revision = readPublishedRevision(url);
    const publicKeys = request.method === "GET"
      ? await loadAdminPreparationKeys(token, env.FIREBASE_PROJECT_ID)
      : await loadAnalysisKeys(token, env.FIREBASE_PROJECT_ID);
    const keys = loadAdminKeyDocument(env, publicKeys);
    const id = playerAuth[1];
    if (request.method === "GET") {
      const catalog = await loadConfirmedStaticCatalog(env, revision);
      const result = await readStaticPlayerAuth(env, catalog, admin, keys, id);
      await loadConfirmedStaticCatalog(env, revision);
      return respond(request, env, result);
    }
    const source = await readRequestTextWithLimit(request, 4096, "認証設定の入力が大きすぎます。");
    const input = JSON.parse(source);
    return respond(request, env, await changeReservedStaticPlayerAuth(env, revision, admin, keys, id, input));
  }
  if (url.pathname === PATHS.status && request.method === "GET") {
    return respond(request, env, await loadStaticPublicationStatus(env, admin));
  }
  if (url.pathname === PATHS.reserve && request.method === "POST") {
    return respond(request, env, await reserveStaticDraft(env, admin, await readPublicationMetadata(request)));
  }
  if (url.pathname === PATHS.release && request.method === "POST") {
    return respond(request, env, await releaseStaticDraftReservation(env, admin, await readPublicationMetadata(request)));
  }
  const isStaticCalculation = url.pathname === PATHS.tournamentCalculation;
  const isStaticCommit = url.pathname === PATHS.tournamentCommit;
  if ((isStaticCalculation || isStaticCommit) && request.method === "POST") {
    const input = await request.json();
    // 大会の申請・確定は外枠がオブジェクト。履歴や申請の個別検証・受理範囲は下位で維持する。
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new PublicationRequestError(isStaticCalculation ? "大会変更申請が不正です。" : "大会確定申請が不正です。");
    }
    const publicKeys = await loadAdminPreparationKeys(token, env.FIREBASE_PROJECT_ID,
      "大会処理に必要な鍵の読み取り準備に失敗しました。");
    const keys = loadAdminKeyDocument(env, publicKeys);
    const result = isStaticCalculation
      ? await loadStaticTournamentCalculation(env, admin, input, keys)
      : await commitStaticTournament(env, admin, input.proposal, input.commit, keys, publicKeys);
    return respond(request, env, result);
  }
  const staticParts = url.pathname === PATHS.parts;
  const staticPlayerAdd = url.pathname === PATHS.playerAdd;
  const staticPlayerDisplay = url.pathname === PATHS.playerDisplay;
  const staticPlayerDelete = url.pathname === PATHS.playerDelete;
  if ((staticParts || staticPlayerAdd || staticPlayerDisplay || staticPlayerDelete) && request.method === "POST") {
    if (staticParts) assertGlobalPublisher(admin);
    const input = staticParts ? await request.json() : await readPublicationMetadata(request);
    const publicKeys = await loadAnalysisKeys(token, env.FIREBASE_PROJECT_ID);
    const keys = loadAdminKeyDocument(env, publicKeys);
    const result = staticParts
      ? await publishStaticParts(env, admin, input, keys)
      : staticPlayerDelete
        ? await deleteStaticPlayer(env, admin, input, keys,
          id => loadStaticPlayerDraft(admin, token, env.FIREBASE_PROJECT_ID, id, input["draft-token"], input["expected-revision"], fetch, true),
          (catalog, id) => readStaticPlayerAuth(env, catalog, admin, keys, id))
      : await publishStaticPlayer(env, admin, input, keys,
        id => loadStaticPlayerDraft(admin, token, env.FIREBASE_PROJECT_ID, id, input["draft-token"], input["expected-revision"]), staticPlayerAdd);
    /** @type {import("../../packages/shared/src/types/static-admin-api.ts").StaticPublicationConfirmedResponse} */
    const response = { revision: result.revision, status: "published" };
    return respond(request, env, response);
  }
  if (url.pathname === PATHS.notices && request.method === "POST") {
    const result = await publishStaticNotice(env, admin, await request.json());
    /** @type {import("../../packages/shared/src/types/static-admin-api.ts").StaticPublicationConfirmedResponse} */
    const response = { revision: result.revision, status: "published" };
    return respond(request, env, response);
  }
  // 新形式は専用URLでのみ取得します。未移行の場合は旧R2へフォールバックしません。
  const staticTournament = url.pathname.startsWith(PATHS.tournamentPrefix)
    ? /^([a-zA-Z0-9_-]{1,128})$/.exec(url.pathname.slice(PATHS.tournamentPrefix.length))
    : null;
  const isStaticPlayers = url.pathname === PATHS.players;
  const isStaticHistory = url.pathname === PATHS.ratingHistory;
  const isStaticEditable = url.pathname === PATHS.editableTournaments;
  if ((staticTournament || isStaticPlayers || isStaticHistory || isStaticEditable) && request.method === "GET") {
    const revision = readPublishedRevision(url);
    const catalog = await loadConfirmedStaticCatalog(env, revision);
    const publicKeys = await loadAdminPreparationKeys(token, env.FIREBASE_PROJECT_ID);
    const keys = loadAdminKeyDocument(env, publicKeys);
    if (isStaticEditable) return respond(request, env, await readEditableStaticTournamentIds(env, catalog, admin, keys));
    if (isStaticPlayers) {
      const players = await readStaticAdminPlayers(env.STATIC_ASSETS, catalog, admin, keys);
      /** @type {import("../../packages/shared/src/types/static-admin-api.ts").StaticAdminPlayersResponse} */
      const result = { revision, players };
      return respond(request, env, result);
    }
    if (isStaticHistory) return respond(request, env, await readStaticRatingHistory(env.STATIC_ASSETS, catalog, admin, keys));
    return respond(request, env, await readStaticAdminTournament(env.STATIC_ASSETS, catalog, admin, staticTournament[1], keys));
  }
  return null;
}
