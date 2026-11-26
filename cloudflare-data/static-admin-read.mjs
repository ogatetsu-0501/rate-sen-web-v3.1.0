import { readCatalogAsset, readStaticCatalog } from "./static-data-catalog.mjs";
import { openAdminAsset } from "./static-admin-crypto.mjs";
import { callPublicationCoordinator } from "./static-publication-coordinator.mjs";
import { validateTournamentSnapshot } from "./validate.mjs";
import { PublicationRequestError } from "./publication-api.mjs";
import { validStates } from "./rating-history.mjs";

const ID = /^[a-zA-Z0-9_-]{1,128}$/;

/** DOと静的カタログを照合して、指定された確定リビジョンだけを読みます。 */
export async function loadConfirmedStaticCatalog(env, revision) {
  const state = await callPublicationCoordinator(env.PUBLICATION_COORDINATOR, "status");
  if (!state || state.revision !== revision || state.reservation?.phase === "activation") {
    throw new PublicationRequestError("確定済み公開版を確認できません。", 409);
  }
  return readStaticCatalog(env.STATIC_ASSETS, state);
}

/** 管理専用原本は本人・共同管理者・スーパー管理者だけが取得できます。 */
export async function readStaticAdminTournament(assets, catalog, admin, id, keys) {
  if (typeof id !== "string" || !ID.test(id)) throw new PublicationRequestError("大会IDが不正です。");
  const path = "/data/admin/tournaments/" + id + ".json";
  if (!Object.hasOwn(catalog.manifest, path)) throw new PublicationRequestError("大会原本がありません。", 404);
  const { text } = await readCatalogAsset(assets, catalog, path);
  const snapshot = await openAdminAsset(path, text, keys);
  validateTournamentSnapshot(snapshot);
  const tournament = snapshot.tournament;
  if (snapshot.version !== 2 || tournament["tournament-id"] !== id) throw new PublicationRequestError("大会原本が一致しません。", 503);
  const owner = tournament["owner-uid"] || tournament["created-by-uid"];
  const isOwner = !!admin.uid && owner === admin.uid;
  const isCoManager = !!admin.uid && Array.isArray(tournament["manager-uids"]) && tournament["manager-uids"].includes(admin.uid);
  const canRead = admin.role === "super-admin" || (admin.role === "admin" && (isOwner || isCoManager));
  if (!canRead) throw new PublicationRequestError("大会原本の閲覧権限がありません。", 403);
  return snapshot;
}

/** 既存管理者向けレート履歴APIと同じ閲覧範囲で、確定済み静的履歴を読みます。 */
export async function readStaticRatingHistory(assets, catalog, admin, keys) {
  if (!admin.uid || !["admin", "super-admin"].includes(admin.role)) throw new PublicationRequestError("レート履歴の閲覧権限がありません。", 403);
  const path = "/data/admin/rating-history.json";
  const { text } = await readCatalogAsset(assets, catalog, path);
  const history = await openAdminAsset(path, text, keys);
  const valid = history?.version === 1 && Array.isArray(history.resets) && Array.isArray(history.checkpoints)
    && history.checkpoints.every(checkpoint => typeof checkpoint?.["event-key"] === "string" && validStates(checkpoint.players));
  if (!valid) throw new PublicationRequestError("確定レート履歴が不正です。", 503);
  return { revision: catalog.revision, history };
}
