import { PublicWorkerError } from "../publication/publication-errors.mjs";
// 管理専用の静的データはWorkerだけが持つ鍵で暗号化します。
// 一般利用者・通常管理者のブラウザへ管理用の共通鍵を配布しません。
const KEY_ID = /^[a-zA-Z0-9_-]{1,128}$/;
const ADMIN_PATH = /^\/data\/admin\/(?:players|rating-history|publication-state|tournaments\/[a-zA-Z0-9_-]{1,128})\.json$/;
const encoder = new TextEncoder();

export function isAdminAssetPath(path) {
  return typeof path === "string" && ADMIN_PATH.test(path);
}

function decode(text) {
  return Uint8Array.from(atob(text), character => character.charCodeAt(0));
}

function encode(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

function hasFields(value, fields) {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

/** 平文の管理情報が静的マニフェストへ混入しないよう、暗号化済みの厳密な形式だけを許可します。 */
export function validateAdminEnvelope(value) {
  const data = value?.["private-data"];
  const valid = hasFields(value, ["version", "scope", "private-data"]) && value.version === 1
    && value.scope === "admin" && hasFields(data, ["key-id", "iv", "ciphertext"])
    && typeof data["key-id"] === "string" && KEY_ID.test(data["key-id"])
    && typeof data.iv === "string" && typeof data.ciphertext === "string";
  if (!valid || decode(data.iv).length !== 12 || decode(data.ciphertext).length < 16) {
    throw new PublicWorkerError("管理専用JSONの暗号化形式が不正です。");
  }
  return data;
}

/** 管理用秘密鍵は環境変数へ設定し、通常のFirebase共通鍵とは異なるものに限定します。 */
export function loadAdminKeyDocument(env, publicKeys) {
  let value;
  try {
    value = JSON.parse(env.STATIC_ADMIN_KEYS ?? "");
  } catch {
    throw new PublicWorkerError("管理専用鍵の設定が不足しています。");
  }
  const keys = value?.keys;
  const activeId = value?.["active-key-id"];
  const valid = typeof activeId === "string" && KEY_ID.test(activeId)
    && !!keys && typeof keys === "object" && !Array.isArray(keys) && Object.hasOwn(keys, activeId)
    && Object.entries(keys).every(([id, key]) => KEY_ID.test(id) && typeof key === "string" && decode(key).length === 32);
  if (!valid || !publicKeys?.keys) throw new PublicWorkerError("管理専用鍵または一般用鍵の設定が不正です。");
  // Base64表記の違いによる同一鍵の見逃しを防ぎます。
  const publicValues = new Set(Object.values(publicKeys.keys).map(key => encode(decode(key))));
  if (Object.entries(keys).some(([id, key]) => Object.hasOwn(publicKeys.keys, id) || publicValues.has(encode(decode(key))))) {
    throw new PublicWorkerError("管理専用鍵と一般用鍵は分離してください。");
  }
  return value;
}

async function importKey(document, id) {
  const raw = Object.hasOwn(document.keys, id) && document.keys[id];
  if (!raw) throw new PublicWorkerError("管理専用復号鍵が見つかりません。");
  return crypto.subtle.importKey("raw", decode(raw), "AES-GCM", false, ["encrypt", "decrypt"]);
}

function context(path, id) {
  if (!isAdminAssetPath(path)) throw new PublicWorkerError("管理専用JSONのパスが不正です。");
  // 別大会・別ファイルへ暗号文を移しても復号できないようにします。
  return encoder.encode(JSON.stringify(["beyrate-static-admin-v1", path, id]));
}

export async function sealAdminAsset(path, value, document) {
  const id = document["active-key-id"];
  const additionalData = context(path, id);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await importKey(document, id);
  const bytes = encoder.encode(JSON.stringify(value));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData }, key, bytes);
  return JSON.stringify({ version: 1, scope: "admin", "private-data": {
    "key-id": id, iv: encode(iv), ciphertext: encode(new Uint8Array(encrypted)),
  } });
}

/** 認可済みWorker内部のみで利用する復号処理です。ブラウザへ鍵を返しません。 */
export async function openAdminAsset(path, text, document) {
  const data = validateAdminEnvelope(JSON.parse(text));
  const id = data["key-id"];
  const key = await importKey(document, id);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(data.iv), additionalData: context(path, id) },
    key, decode(data.ciphertext));
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plain));
}
