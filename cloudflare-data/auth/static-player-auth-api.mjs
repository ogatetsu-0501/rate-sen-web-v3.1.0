import { PublicationRequestError } from "../publication/publication-errors.mjs";
import { loadStaticPlayerOriginals } from "../players/static-player-master.mjs";
import { readPlayerAuthentication, updatePlayerAuthentication } from "./player-auth-transaction.mjs";
import { loadPlayerAuthWriterToken } from "./player-auth-writer.mjs";
import { callPublicationCoordinator } from "../publication/static-publication-coordinator.mjs";
import { readPublicationCatalog } from "../storage/static-data-catalog.mjs";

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
  if (!admin?.uid || admin.uid === env.PLAYER_AUTH_WRITER_UID || !["admin", "super-admin"].includes(admin.role)) {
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

/** 認証設定だけを返し、実名・所有者などは返しません。
 * @returns {Promise<import("../../packages/shared/src/types/static-admin-api.ts").PlayerAuthReadResponse>}
 */
export async function readStaticPlayerAuth(env, catalog, admin, keys, id, fetcher = fetch, loadWriter = loadPlayerAuthWriterToken) {
  assertStaticPlayerAuthEnabled(env);
  const master = await loadAuthTarget(env, catalog, admin, keys, id);
  const writerToken = await loadWriter(env, fetcher);
  const record = await readPlayerAuthentication(admin, master, writerToken, env.FIREBASE_PROJECT_ID, fetcher);
  return { revision: catalog.revision, "player-id": id, auth: authState(record) };
}

/** 公開リビジョンを変更せず、認証原本だけを更新します。
 * @returns {Promise<import("../../packages/shared/src/types/static-admin-api.ts").PlayerAuthWriteResponse>}
 */
export async function changeStaticPlayerAuth(env, catalog, admin, keys, id, input, fetcher = fetch, loadWriter = loadPlayerAuthWriterToken, beforeCommit = async () => {}) {
  assertStaticPlayerAuthEnabled(env);
  if (input?.["player-id"] !== id) throw new PublicationRequestError("選手IDが一致しません。");
  const master = await loadAuthTarget(env, catalog, admin, keys, id);
  // 管理者の認証トークンはこの関数に渡さず、専用資格情報だけでFirestoreを操作します。
  const writerToken = await loadWriter(env, fetcher);
  const result = await updatePlayerAuthentication(admin, master, writerToken, env.FIREBASE_PROJECT_ID, input, fetcher, beforeCommit);
  return { revision: catalog.revision, "player-id": id, auth: authState(result.player), changed: result.changed };
}

/**
 * 外部公開APIと認証確定を同じDOで排他します。
 * 予約後の確定版を読み、Firestoreの確定直前にもフェンスを照合します。
 * 確定応答が不明なら予約を維持し、期限切れ後は古い処理を再利用しません。
 */
export async function withStaticPlayerAuthReservation(env, admin, revision, operation) {
  assertStaticPlayerAuthEnabled(env);
  const namespace = env.PUBLICATION_COORDINATOR;
  const state = await callPublicationCoordinator(namespace, "status");
  if (!state?.["catalog-digest"] || state.revision !== revision) {
    throw new PublicationRequestError("確定済み公開版が変更されています。再読み込みしてください。", 409);
  }
  // 画面の下書きトークンとは別に、内部処理ごとに新規発行します。
  const reserved = await callPublicationCoordinator(namespace, "reserve-auth", {
    owner: admin.uid, token: crypto.randomUUID(), revision, active: state.active,
    "catalog-digest": state["catalog-digest"],
  });
  const lock = { owner: admin.uid, fence: reserved.reservation.fence };
  let hasCommitPossiblyStarted = false;
  let hasSucceeded = false;
  try {
    const catalog = await readPublicationCatalog(env.STATIC_ASSETS, reserved);
    const result = await operation(catalog, async () => {
      // DO応答が失われた場合も保守的に予約を残します。
      hasCommitPossiblyStarted = true;
      await callPublicationCoordinator(namespace, "start-auth-commit", lock);
    });
    hasSucceeded = true;
    return result;
  } finally {
    if (hasSucceeded || !hasCommitPossiblyStarted) {
      // 解放応答喪失は確定結果を失敗に変えず、期限切れで解決します。
      await callPublicationCoordinator(namespace, "release-auth", lock).catch(() => {});
    }
  }
}

/** 本番ルートは必ず予約付きの入口を使用します。 */
export async function changeReservedStaticPlayerAuth(env, revision, admin, keys, id, input, fetcher = fetch, loadWriter = loadPlayerAuthWriterToken) {
  return withStaticPlayerAuthReservation(env, admin, revision, (catalog, beforeCommit) =>
    changeStaticPlayerAuth(env, catalog, admin, keys, id, input, fetcher, loadWriter, beforeCommit));
}
