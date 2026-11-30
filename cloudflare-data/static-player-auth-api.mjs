import { PublicationRequestError } from "./publication-api.mjs";
import { loadStaticPlayerOriginals } from "./static-player-master.mjs";
import { readPlayerAuthentication, updatePlayerAuthentication } from "./player-auth-transaction.mjs";

const ID = /^[a-zA-Z0-9_-]{1,128}$/;

/** 移行確認後のみ有効にする。旧経路停止も必須です。 */
export function assertStaticPlayerAuthEnabled(env) {
  if (env.STATIC_PLAYER_AUTH_ENABLED !== "true" || env.STATIC_MIGRATION_FREEZE !== "true") {
    throw new PublicationRequestError("認証設定の独立管理はまだ有効化されていません。", 409);
  }
}

/** 確定静的原本から対象選手と所有権を確認します。 */
async function loadAuthTarget(env, catalog, admin, keys, id) {
  if (typeof id !== "string" || !ID.test(id)) throw new PublicationRequestError("選手IDが不正です。");
  if (!admin?.uid || !["admin", "super-admin"].includes(admin.role)) {
    throw new PublicationRequestError("認証設定の編集権限がありません。", 403);
  }
  const players = await loadStaticPlayerOriginals(env.STATIC_ASSETS, catalog, keys);
  const master = players.find(player => player["management-id"] === id);
  if (!master) throw new PublicationRequestError("確定選手がありません。", 404);
  if (admin.role !== "super-admin" && master["created-by-uid"] !== admin.uid) {
    throw new PublicationRequestError("認証設定の編集権限がありません。", 403);
  }
  return master;
}

function authState(record) {
  if (!record) return null;
  return { "login-id": record["login-id"], "firebase-uid": record["firebase-uid"],
    "is-login-enabled": record["is-login-enabled"] };
}

/** 認証設定だけを返し、実名・所有者などは返しません。 */
export async function readStaticPlayerAuth(env, catalog, admin, token, keys, id, fetcher = fetch) {
  assertStaticPlayerAuthEnabled(env);
  const master = await loadAuthTarget(env, catalog, admin, keys, id);
  const record = await readPlayerAuthentication(admin, master, token, env.FIREBASE_PROJECT_ID, fetcher);
  return { revision: catalog.revision, "player-id": id, auth: authState(record) };
}

/** 公開リビジョンを変更せず、認証原本だけを更新します。 */
export async function changeStaticPlayerAuth(env, catalog, admin, token, keys, id, input, fetcher = fetch) {
  assertStaticPlayerAuthEnabled(env);
  if (input?.["player-id"] !== id) throw new PublicationRequestError("選手IDが一致しません。");
  const master = await loadAuthTarget(env, catalog, admin, keys, id);
  const result = await updatePlayerAuthentication(admin, master, token, env.FIREBASE_PROJECT_ID, input, fetcher);
  return { revision: catalog.revision, "player-id": id, auth: authState(result.player), changed: result.changed };
}
