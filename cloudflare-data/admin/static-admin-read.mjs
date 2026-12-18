import { readCatalogAsset, readStaticCatalog } from "../storage/static-data-catalog.mjs";
import { openAdminAsset } from "./static-admin-crypto.mjs";
import { CoordinatorError, readPublicationCoordinatorStatus } from "../publication/static-publication-coordinator.mjs";
import { validateTournamentSnapshot } from "../tournaments/validate.mjs";
import { PublicationConflictError, PublicationRequestError, legacyWorkerErrorStatus } from "../publication/publication-errors.mjs";
import { validStates } from "../rating/rating-history-validation.mjs";
import { readMasterState } from "../masters/static-master-publication.mjs";

const ID = /^[a-zA-Z0-9_-]{1,128}$/;

/** DOと静的カタログを照合して、指定された確定リビジョンだけを読みます。 */
export async function loadConfirmedStaticCatalog(env, revision) {
  const state = await readPublicationCoordinatorStatus(env.PUBLICATION_COORDINATOR);
  if (!state || state.revision !== revision || state.reservation?.phase === "activation") {
    throw new PublicationRequestError("確定済み公開版を確認できません。", 409);
  }
  return readStaticCatalog(env.STATIC_ASSETS, state);
}

/** 管理データの読取箇所で明示的に適用し、配信や照合処理向けの共通ストレージ挙動は変えない。 */
export function adminReadAssets(assets, message = "管理用データを読み取れません。") {
  if (typeof assets?.fetch !== "function") return assets;
  const read = async operation => {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof Error) || error instanceof SyntaxError
        || error instanceof PublicationRequestError || error instanceof PublicationConflictError || error instanceof CoordinatorError) {
        throw error;
      }
      throw new PublicationRequestError(message, legacyWorkerErrorStatus(error));
    }
  };
  return {
    async fetch(request) {
      const response = await read(() => assets.fetch(request));
      return { ok: response.ok, text: () => read(() => response.text()) };
    },
  };
}

/** 管理専用原本は本人・共同管理者・スーパー管理者だけが取得できます。 */
export async function readStaticAdminTournament(assets, catalog, admin, id, keys) {
  if (typeof id !== "string" || !ID.test(id)) throw new PublicationRequestError("大会IDが不正です。");
  const path = "/data/admin/tournaments/" + id + ".json";
  if (!Object.hasOwn(catalog.manifest, path)) throw new PublicationRequestError("大会原本がありません。", 404);
  const { text } = await readCatalogAsset(adminReadAssets(assets, "確定大会原本を読み取れません。"), catalog, path);
  const snapshot = await openAdminAsset(path, text, keys);
  validateTournamentSnapshot(snapshot);
  const tournament = snapshot.tournament;
  if (snapshot.version !== 2 || tournament["tournament-id"] !== id) throw new PublicationRequestError("大会原本が一致しません。", 503);
  if (!canReadTournament(admin, tournament)) throw new PublicationRequestError("大会原本の閲覧権限がありません。", 403);
  return snapshot;
}

/** 原本・要約で同じ権限を使う。 */
function canReadTournament(admin, tournament) {
  const owner = tournament["owner-uid"] || tournament["created-by-uid"];
  const isOwner = !!admin.uid && owner === admin.uid;
  const isCoManager = !!admin.uid && Array.isArray(tournament["manager-uids"]) && tournament["manager-uids"].includes(admin.uid);
  return !!admin.uid && (admin.role === "super-admin" || (admin.role === "admin" && (isOwner || isCoManager)));
}

/** 既存管理者向けレート履歴APIと同じ閲覧範囲で、確定済み静的履歴を読みます。
 * @returns {Promise<import("../../packages/shared/src/types/static-admin-api.ts").StaticAdminRatingHistoryResponse>}
 */
export async function readStaticRatingHistory(assets, catalog, admin, keys) {
  if (!admin.uid || !["admin", "super-admin"].includes(admin.role)) throw new PublicationRequestError("レート履歴の閲覧権限がありません。", 403);
  const path = "/data/admin/rating-history.json";
  // 固定パスの取得・完全性照合の失敗は、入力や認証ではなく配信元の異常です。
  const { text } = await readCatalogAsset(assets, catalog, path).catch(() => {
    throw new PublicationRequestError("確定レート履歴を読み取れません。", 503);
  });
  const history = await openAdminAsset(path, text, keys);
  const valid = history?.version === 1 && Array.isArray(history.resets) && Array.isArray(history.checkpoints)
    && history.checkpoints.every(checkpoint => typeof checkpoint?.["event-key"] === "string" && validStates(checkpoint.players));
  if (!valid) throw new PublicationRequestError("確定レート履歴が不正です。", 503);
  return { revision: catalog.revision, history };
}

/** 管理用原本を取得可能な大会IDだけ返し、他大会の所有者情報は返しません。
 * @returns {Promise<import("../../packages/shared/src/types/static-admin-api.ts").StaticEditableTournamentsResponse>}
 */
export async function readEditableStaticTournamentIds(env, catalog, admin, keys) {
  if (!admin.uid || !["admin", "super-admin"].includes(admin.role)) throw new PublicationRequestError("大会の閲覧権限がありません。", 403);
  const state = await readMasterState(env, catalog, keys);
  return { revision: catalog.revision, "tournament-ids": state["snapshot-catalog"]
    .filter(entry => canReadTournament(admin, entry.tournament)).map(entry => entry.tournament["tournament-id"]) };
}
