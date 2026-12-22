import { PublicWorkerError } from "../publication/publication-errors.mjs";
const UID = /^[a-zA-Z0-9_-]{1,128}$/;

/** Firestoreに残す認証用の項目だけを取り出します。表示名やレート属性は含めません。 */
export function toPlayerAuthRecord(player) {
  const record = {
    "management-id": player["management-id"],
    "login-id": player["login-id"],
    "firebase-uid": player["firebase-uid"],
    "is-login-enabled": player["is-login-enabled"],
    "updated-at": player["updated-at"],
  };
  // 既存Rulesの所有者判定に必要な場合だけ保持します。
  if (player["created-by-uid"]) record["created-by-uid"] = player["created-by-uid"];
  return record;
}

/**
 * 同一ログインIDは単一UIDに対応させます。
 * 初回パスワード設定前の空UIDや、共有内の無効選手は従来どおり許容します。
 * 認証原本は変更せず、矛盾した状態だけを拒否します。
 */
export function assertPlayerAuthGroups(players) {
  const groups = new Map();
  const loginByUid = new Map();
  for (const player of players) {
    const record = toPlayerAuthRecord(player);
    const loginId = record["login-id"];
    const uid = record["firebase-uid"];
    const hasValidTypes = typeof loginId === "string" && typeof uid === "string"
      && typeof record["is-login-enabled"] === "boolean";
    if (!hasValidTypes) throw new PublicWorkerError("認証項目の型が不正です。");
    if (!loginId) {
      if (uid) throw new PublicWorkerError("ログインIDがない選手にFirebase UIDが紐付いています。");
      continue;
    }
    // Firebaseのメール認証とFirestoreの完全一致検索の違いによる取り違えを防ぎます。
    const isValidLogin = loginId.trim() === loginId && !!loginId.trim() && !loginId.includes("@");
    if (!isValidLogin || (uid && !UID.test(uid))) throw new PublicWorkerError("ログインIDまたはFirebase UIDの形式が不正です。");
    const key = loginId.toLowerCase();
    const group = groups.get(key);
    if (group && group.loginId !== loginId) throw new PublicWorkerError("共有ログインIDの大文字・小文字が一致しません。");
    if (group?.uid && uid && group.uid !== uid) throw new PublicWorkerError("共有ログインIDに複数のFirebase UIDが紐付いています。");
    const previousLogin = uid ? loginByUid.get(uid) : undefined;
    if (previousLogin && previousLogin !== key) throw new PublicWorkerError("同じFirebase UIDに異なるログインIDが紐付いています。");
    if (uid) loginByUid.set(uid, key);
    groups.set(key, { loginId, uid: group?.uid || uid });
  }
}
