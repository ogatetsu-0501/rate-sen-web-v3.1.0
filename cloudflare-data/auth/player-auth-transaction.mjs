import { PublicationRequestError } from "../publication/publication-errors.mjs";
import { planPlayerAuthChange, planLinkedAccountChange } from "./player-auth-change.mjs";
import { AUTH_REGISTRY_PATH, validatePlayerAuthRegistry, assertRegistryRecords, appendPlayerAuthRegistry } from "./player-auth-registry.mjs";

const AUTH_FIELDS = ["management-id", "created-by-uid", "login-id", "firebase-uid", "is-login-enabled", "updated-at", "publication-draft-token"];
const ID = /^[a-zA-Z0-9_-]{1,128}$/;

function encodeFieldValue(value) {
  if (Array.isArray(value)) return { arrayValue: { values: value.map(item => ({ stringValue: item })) } };
  if (typeof value === "boolean") return { booleanValue: value };
  return { stringValue: value };
}

function encodeFields(record) {
  return Object.fromEntries(Object.entries(record).map(([field, value]) => [field, encodeFieldValue(value)]));
}

/** 認証項目だけを復元し、旧表示マスターの値で欠損を補完しません。 */
function decodeRecord(document, root) {
  const fields = document?.fields;
  const id = fields?.["management-id"]?.stringValue;
  const owner = fields?.["created-by-uid"]?.stringValue;
  const loginId = fields?.["login-id"]?.stringValue;
  const uid = fields?.["firebase-uid"]?.stringValue;
  const enabled = fields?.["is-login-enabled"]?.booleanValue;
  const updatedAt = fields?.["updated-at"]?.stringValue;
  const valid = typeof id === "string" && ID.test(id) && document.name === root + "/players/" + id
    && (!Object.hasOwn(fields, "created-by-uid") || typeof owner === "string")
    && typeof loginId === "string" && typeof uid === "string" && typeof enabled === "boolean"
    && typeof updatedAt === "string" && Number.isFinite(Date.parse(updatedAt));
  if (!valid || Object.hasOwn(fields, "publication-draft-token")) {
    throw new PublicationRequestError("認証原本が未移行または旧選手公開中です。", 409);
  }
  const record = { "management-id": id, "login-id": loginId, "firebase-uid": uid,
    "is-login-enabled": enabled, "updated-at": updatedAt };
  if (owner) record["created-by-uid"] = owner;
  return record;
}

/** 専用Workerは登録一覧と操作管理者の現在の権限を読み取ります。 */
async function loadRegistry(root, headers, fetcher, transaction) {
  const query = transaction ? "?" + new URLSearchParams({ transaction }) : "";
  const name = root + "/" + AUTH_REGISTRY_PATH;
  const response = await fetcher("https://firestore.googleapis.com/v1/" + name + query, { headers, redirect: "error", cache: "no-store" });
  if (!response.ok) throw new PublicationRequestError("認証原本の登録一覧を取得できません。", 409);
  const document = await response.json();
  const fields = document?.fields;
  const values = fields?.["player-ids"]?.arrayValue;
  if (document?.name !== name || !values || Object.keys(fields).length !== 2
    || (Object.hasOwn(values, "values") && !Array.isArray(values.values))) {
    throw new PublicationRequestError("認証原本の登録一覧が不正です。", 409);
  }
  const registry = { "player-ids": (values.values ?? []).map(value => value?.stringValue),
    "last-added-id": fields["last-added-id"]?.stringValue };
  validatePlayerAuthRegistry(registry);
  return registry;
}

async function assertCurrentAdmin(root, headers, admin, fetcher, transaction) {
  const name = root + "/control-users/" + encodeURIComponent(admin.uid);
  const query = transaction ? "?" + new URLSearchParams({ transaction }) : "";
  const response = await fetcher("https://firestore.googleapis.com/v1/" + name + query, { headers, redirect: "error", cache: "no-store" });
  if (!response.ok) throw new PublicationRequestError("現在の管理者権限を確認できません。", 403);
  const document = await response.json();
  const role = document?.fields?.role?.stringValue;
  const currentRole = role || "super-admin";
  if (document?.name !== name || document.fields?.enabled?.booleanValue !== true
    || (Object.hasOwn(document.fields, "role") && typeof role !== "string") || currentRole !== admin.role) {
    throw new PublicationRequestError("管理者権限が変更されています。再読み込みしてください。", 403);
  }
}

/** 現在の認証原本を1件取得します。静的原本の古い認証値は使用しません。 */
export async function readPlayerAuthentication(admin, master, token, projectId, fetcher = fetch) {
  const id = master?.["management-id"];
  const canEdit = !!admin?.uid && (admin.role === "super-admin"
    || (admin.role === "admin" && master?.["created-by-uid"] === admin.uid));
  if (!canEdit) throw new PublicationRequestError("認証設定の編集権限がありません。", 403);
  if (typeof id !== "string" || !ID.test(id) || typeof projectId !== "string" || !ID.test(projectId) || !token) {
    throw new PublicationRequestError("認証設定の取得条件が不正です。");
  }
  const root = "projects/" + projectId + "/databases/(default)/documents";
  const headers = { authorization: "Bearer " + token };
  await assertCurrentAdmin(root, headers, admin, fetcher);
  const registry = await loadRegistry(root, headers, fetcher);
  const registered = validatePlayerAuthRegistry(registry).has(id);
  const mask = new URLSearchParams();
  for (const field of AUTH_FIELDS) mask.append("mask.fieldPaths", "`" + field + "`");
  const response = await fetcher("https://firestore.googleapis.com/v1/" + root + "/players/" + id + "?" + mask, {
    headers: { authorization: "Bearer " + token }, redirect: "error", cache: "no-store",
  });
  if (response.status === 404) {
    if (registered || master["login-id"] || master["firebase-uid"]) throw new PublicationRequestError("既存認証原本が見つかりません。", 409);
    return null;
  }
  if (!response.ok) throw new PublicationRequestError("認証設定を取得できません。", 503);
  const record = decodeRecord(await response.json(), root);
  if (!registered) throw new PublicationRequestError("登録一覧にない認証原本です。", 409);
  if (record["management-id"] !== id || (record["created-by-uid"] || "") !== (master["created-by-uid"] || "")) {
    throw new PublicationRequestError("選手の所有者またはIDが一致しません。", 409);
  }
  return record;
}

function updateWrite(name, record, exists) {
  return {
    update: { name, fields: encodeFields(record) },
    // 切替前の旧表示フィールドを消さず、認証設定だけを更新します。
    updateMask: { fieldPaths: Object.keys(record).map(field => "`" + field + "`") },
    currentDocument: { exists },
  };
}

/**
 * Firestoreの読み書きを単一トランザクションにまとめます。
 * admin/masterはWorkerで検証した認証済み管理者・確定静的原本を受け取ります。
 * 初回設定用の空UID発行、既存UIDへの追加、選手単位の有効化/無効化だけを扱います。
 * 旧経路停止・Rules移行後のAPI接続用。サービスアカウント鍵は使用しません。
 */
export async function updatePlayerAuthentication(admin, master, token, projectId, input, fetcher = fetch, beforeCommit = async () => {}) {
  const canEdit = !!admin?.uid && (admin.role === "super-admin"
    || (admin.role === "admin" && master?.["created-by-uid"] === admin.uid));
  if (!canEdit) throw new PublicationRequestError("認証設定の編集権限がありません。", 403);
  if (typeof projectId !== "string" || !ID.test(projectId) || typeof token !== "string" || !token) {
    throw new PublicationRequestError("Firebase接続設定が不正です。");
  }
  const root = "projects/" + projectId + "/databases/(default)/documents";
  const url = "https://firestore.googleapis.com/v1/" + root;
  const headers = { authorization: "Bearer " + token, "content-type": "application/json" };
  const post = (path, body) => fetcher(url + path, {
    method: "POST", headers, body: JSON.stringify(body), redirect: "error", cache: "no-store",
  });
  const start = await post(":beginTransaction", { options: { readWrite: {} } });
  if (!start.ok) throw new PublicationRequestError("認証更新を開始できません。", 503);
  const transaction = (await start.json()).transaction;
  if (typeof transaction !== "string" || !transaction) throw new PublicationRequestError("認証更新の応答が不正です。", 503);
  let hasCommitStarted = false;
  try {
    // 同一トランザクションで権限と登録一覧を取得し、取消し・新規発行との競合を検出します。
    await assertCurrentAdmin(root, headers, admin, fetcher, transaction);
    const registry = await loadRegistry(root, headers, fetcher, transaction);
    // 共有ログインの大小文字・UID衝突を全件検出し、読み取った状態で確定します。
    const query = await post(":runQuery", { transaction, structuredQuery: {
      from: [{ collectionId: "players" }],
      select: { fields: AUTH_FIELDS.map(field => ({ fieldPath: "`" + field + "`" })) },
    } });
    if (!query.ok) throw new PublicationRequestError("認証原本を取得できません。", 503);
    const rows = await query.json();
    if (!Array.isArray(rows)) throw new PublicationRequestError("認証原本の応答が不正です。", 503);
    const records = [];
    for (const row of rows) {
      if (row?.document) records.push(decodeRecord(row.document, root));
      else if (!row || row.error || typeof row.readTime !== "string") {
        throw new PublicationRequestError("認証原本の応答が不正です。", 503);
      }
    }
    assertRegistryRecords(registry, records);
    const timestamp = new Date().toISOString();
    const plan = planPlayerAuthChange(admin, master, records, input, timestamp);
    const writes = [];
    if (plan["player-changed"]) {
      writes.push(updateWrite(root + "/players/" + plan.player["management-id"], plan.player, plan["player-exists"]));
    }
    if (!plan["player-exists"]) {
      // 作成済みIDの記録と認証原本は常に一緒に確定します。
      writes.push(updateWrite(root + "/" + AUTH_REGISTRY_PATH, appendPlayerAuthRegistry(registry, input["player-id"]), true));
    }
    if (plan.uid) {
      const response = await fetcher(url + "/accounts/" + encodeURIComponent(plan.uid) + "?" + new URLSearchParams({
        transaction,
      }), { headers, redirect: "error", cache: "no-store" });
      if (!response.ok) throw new PublicationRequestError("既存アカウントを取得できません。", response.status === 404 ? 409 : 503);
      const document = await response.json();
      if (document?.name !== root + "/accounts/" + plan.uid) throw new PublicationRequestError("アカウントの応答が不正です。", 503);
      const account = { "player-id": document.fields?.["player-id"]?.stringValue, enabled: document.fields?.enabled?.booleanValue };
      const next = planLinkedAccountChange(plan, account, timestamp);
      if (next) writes.push(updateWrite(root + "/accounts/" + plan.uid, next, true));
    }
    if (!writes.length) {
      await post(":rollback", { transaction });
      return { changed: false, player: plan.player };
    }
    // Firestoreトランザクション開始後、外部確定の直前に公開予約を再確認します。
    await beforeCommit();
    // 確定応答が失われても自動再送しません。再読込で新状態を確認させます。
    hasCommitStarted = true;
    let response;
    try { response = await post(":commit", { transaction, writes }); }
    catch { throw new PublicationRequestError("認証更新の結果を確認できません。再読み込みしてください。", 503); }
    if (!response.ok) {
      if (response.status === 409) throw new PublicationRequestError("認証設定が競合しました。再読み込みしてください。", 409);
      throw new PublicationRequestError("認証更新を確認できません。再読み込みしてください。", 503);
    }
    return { changed: true, player: plan.player };
  } catch (error) {
    // 送信前だけロールバックします。確定送信後は成功・失敗の結果を推測しません。
    if (!hasCommitStarted) await post(":rollback", { transaction }).catch(() => undefined);
    throw error;
  }
}
