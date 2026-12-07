import { assertPlayerAuthGroups, toPlayerAuthRecord } from "../auth/player-auth-record.mjs";
import { migrationDigest } from "../static-migration-digest.mjs";

const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const DISPLAY_FIELDS = ["management-id", "player-name", "is-anonymous", "is-active", "is-rating-participant", "created-at"];
const SOURCE_FIELDS = [...DISPLAY_FIELDS, "created-by-uid", "login-id", "user-id", "firebase-uid", "is-login-enabled", "updated-at"];
const ACCOUNT_FIELDS = ["player-id", "enabled", "updated-at"];
const EMAIL_DOMAIN = "@rate-sen.invalid";

function validDate(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function indexRows(rows, label) {
  if (!Array.isArray(rows)) throw new Error(label + "が不足しています。");
  const result = new Map();
  for (const row of rows) {
    const valid = typeof row?.id === "string" && ID.test(row.id) && !!row.data
      && typeof row.data === "object" && !Array.isArray(row.data) && !result.has(row.id);
    if (!valid) throw new Error(label + "のIDまたは形式が不正です。");
    result.set(row.id, row.data);
  }
  return result;
}

/** 旧選手原本の既知フィールドのみを認証専用レコードに変換します。 */
function normalizeSource(id, data) {
  const validFields = Object.keys(data).every(key => SOURCE_FIELDS.includes(key));
  if (!validFields) throw new Error("未対応フィールドまたは公開中の選手が存在します。");
  const loginId = data["login-id"] ?? "";
  const uid = data["firebase-uid"] ?? "";
  const legacyId = data["user-id"] ?? "";
  const owner = data["created-by-uid"];
  const hasLogin = !!loginId || !!uid || !!legacyId;
  // 旧管理画面とRulesの両方でログイン有効となる、明示的な有効選手の欠損だけ補完します。
  const canRestoreLoginEnabled = !Object.hasOwn(data, "is-login-enabled")
    && typeof data["is-active"] === "boolean" && data["is-active"];
  const validLoginEnabled = typeof data["is-login-enabled"] === "boolean" || canRestoreLoginEnabled;
  const validAuth = typeof loginId === "string" && loginId.length <= 128 && typeof uid === "string"
    && typeof legacyId === "string" && (!legacyId || legacyId === loginId)
    && (!Object.hasOwn(data, "login-id") || typeof data["login-id"] === "string")
    && (!Object.hasOwn(data, "firebase-uid") || typeof data["firebase-uid"] === "string")
    && (!Object.hasOwn(data, "user-id") || typeof data["user-id"] === "string")
    && (!Object.hasOwn(data, "created-by-uid") || typeof owner === "string")
    && (!hasLogin || (Object.hasOwn(data, "login-id") && validLoginEnabled));
  if (!validAuth) throw new Error("ログイン設定に旧形式または欠損があります。");
  const validDisplay = data["management-id"] === id && typeof data["player-name"] === "string"
    && !!data["player-name"].trim() && validDate(data["created-at"]) && validDate(data["updated-at"])
    && ["is-anonymous", "is-active", "is-rating-participant", "is-login-enabled"].every(key =>
      !Object.hasOwn(data, key) || typeof data[key] === "boolean");
  if (!validDisplay) throw new Error("選手原本の必須項目が不正です。");

  // 既存の既定値で正規化し、明示的な無効設定は維持します。原本自体は変更しません。
  const active = data["is-active"] ?? true;
  const normalized = {
    "management-id": id, "player-name": data["player-name"], "is-anonymous": data["is-anonymous"] ?? false,
    "is-active": active, "is-rating-participant": data["is-rating-participant"] ?? true,
    "created-at": data["created-at"], "updated-at": data["updated-at"],
    "login-id": loginId, "firebase-uid": uid, "is-login-enabled": data["is-login-enabled"] ?? active,
  };
  if (owner) normalized["created-by-uid"] = owner;
  return normalized;
}

/**
 * Firestoreの原本・確定静的表示マスター・accounts・Firebase Authを照合します。
 * 返す計画はメモリ内のみ。データの更新、UIDの再発行、アカウント修復は行いません。
 */
export async function planPlayerAuthMigration({ players, accounts, staticPlayers, authUsers, revision }) {
  const validInput = Number.isSafeInteger(revision) && revision >= 1 && Array.isArray(staticPlayers)
    && !!staticPlayers.length && Array.isArray(authUsers);
  if (!validInput) throw new Error("移行元の確定公開版が不正です。");
  const sourceById = indexRows(players, "選手原本");
  const accountByUid = indexRows(accounts, "アカウント原本");
  const staticById = indexRows(staticPlayers.map(data => ({ id: data?.["management-id"], data })), "静的選手原本");
  if (sourceById.size !== staticById.size) throw new Error("未公開または欠落した選手が存在します。");
  const normalized = [];
  for (const [id, data] of sourceById) {
    const player = normalizeSource(id, data);
    const published = staticById.get(id);
    // updated-atは初回パスワード設定でも変動するため、静的表示原本との同値条件に含めません。
    const sameDisplay = !!published && DISPLAY_FIELDS.every(key => published[key] === player[key])
      && (published["created-by-uid"] || "") === (player["created-by-uid"] || "");
    if (!sameDisplay) throw new Error("確定済み選手の表示情報または所有者が一致しません。");
    normalized.push(player);
  }

  assertPlayerAuthGroups(normalized);
  const linkedByUid = new Map();
  const groups = new Map();
  for (const player of normalized) {
    const uid = player["firebase-uid"];
    const loginId = player["login-id"];
    if (loginId) groups.set(loginId, (groups.get(loginId) ?? 0) + 1);
    if (!uid) continue;
    const group = linkedByUid.get(uid) ?? [];
    group.push(player);
    linkedByUid.set(uid, group);
  }

  // 代表選手ID、有効状態、UIDの実在を検証し、accountsは一切変更対象にしません。
  if (accountByUid.size !== linkedByUid.size) throw new Error("選手とアカウントの件数が一致しません。");
  const authByUid = new Map();
  const authByEmail = new Map();
  for (const user of authUsers) {
    const valid = typeof user?.uid === "string" && ID.test(user.uid) && typeof user.email === "string"
      && typeof user.disabled === "boolean" && !authByUid.has(user.uid) && !authByEmail.has(user.email.toLowerCase());
    if (!valid) throw new Error("Firebase Authの照合結果が不正です。");
    authByUid.set(user.uid, user);
    authByEmail.set(user.email.toLowerCase(), user);
  }
  for (const [uid, group] of linkedByUid) {
    const account = accountByUid.get(uid);
    const user = authByUid.get(uid);
    const enabled = group.some(player => player["is-login-enabled"]);
    const validAccount = !!account && Object.keys(account).every(key => ACCOUNT_FIELDS.includes(key))
      && group.some(player => player["management-id"] === account["player-id"])
      && typeof account.enabled === "boolean" && account.enabled === enabled && validDate(account["updated-at"]);
    if (!validAccount) throw new Error("共有アカウントの代表選手または有効状態が一致しません。");
    if (!user || user.email !== group[0]["login-id"] + EMAIL_DOMAIN || (enabled && user.disabled)) {
      throw new Error("Firebase AuthのUID・メールアドレス・有効状態が一致しません。");
    }
  }

  // Auth作成済みだがFirestore未紐付けのIDは自動紐付けせず、確認が必要な件数だけを報告します。
  const pending = normalized.filter(player => !!player["login-id"] && !player["firebase-uid"]);
  const orphanPendingEmails = new Set();
  for (const player of pending) {
    const email = player["login-id"] + EMAIL_DOMAIN;
    const user = authByEmail.get(email.toLowerCase());
    if (!user) continue;
    if (user.email !== email) throw new Error("初回設定対象のメールアドレス表記が一致しません。");
    const linked = linkedByUid.get(user.uid);
    if (linked && linked[0]["login-id"] !== player["login-id"]) throw new Error("初回設定対象のUIDが競合しています。");
    if (!linked) orphanPendingEmails.add(email);
  }

  const records = normalized.map(toPlayerAuthRecord).sort((a, b) => a["management-id"].localeCompare(b["management-id"]));
  const orderRows = rows => rows.slice().sort((a, b) => a.id.localeCompare(b.id));
  const sourceDigest = await migrationDigest({ revision, players: orderRows(players), accounts: orderRows(accounts),
    staticPlayers: [...staticById.values()].sort((a, b) => a["management-id"].localeCompare(b["management-id"])),
    authUsers: authUsers.slice().sort((a, b) => a.uid.localeCompare(b.uid)) });
  const targetDigest = await migrationDigest(records);
  const report = {
    status: "dry-run", revision, "player-count": records.length, "account-count": accountByUid.size,
    "issued-player-count": normalized.filter(player => !!player["firebase-uid"]).length,
    "pending-player-count": pending.length,
    "unregistered-player-count": normalized.filter(player => !player["login-id"]).length,
    "shared-login-count": [...groups.values()].filter(count => count > 1).length,
    "disabled-player-count": records.filter(record => !record["is-login-enabled"]).length,
    "unlinked-auth-account-count": orphanPendingEmails.size,
    "source-digest": sourceDigest, "target-digest": targetDigest,
  };
  return { records, report };
}
