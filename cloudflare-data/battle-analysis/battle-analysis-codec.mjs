import { MAX_SUBMISSION_EVENTS, MIN_SUBMISSION_EVENTS } from "../../packages/shared/src/battle-analysis-count.mjs";
import { PublicWorkerError, PublicationRequestError } from "../publication/publication-errors.mjs";

const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FIELDS = ["version", "batch-id", "owner-id", "left-bey", "right-bey", "events", "created-at"];
const SIDES = ["left", "right"];
const FINISHES = ["spin", "over", "burst", "extreme"];

function hasFields(value, fields) {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

/** 全シュート・所有者・バッチIDを検証し、余分なフィールドを保存しません。 */
export function validateAnalysisBatch(value, uid, isImport = false) {
  const validBey = bey => hasFields(bey, ["parts"]) && Array.isArray(bey.parts)
    && bey.parts.length >= 2 && bey.parts.length <= 8
    && bey.parts.every(part => typeof part === "string" && !!part.trim() && part.length <= 128);
  const valid = hasFields(value, FIELDS) && value.version === 1
    && typeof value["batch-id"] === "string" && (isImport ? ID : UUID).test(value["batch-id"])
    && typeof value["owner-id"] === "string" && !!value["owner-id"] && value["owner-id"].length <= 128
    && (isImport || value["owner-id"] === uid)
    && typeof value["created-at"] === "string" && Number.isFinite(Date.parse(value["created-at"]))
    && validBey(value["left-bey"]) && validBey(value["right-bey"])
    && Array.isArray(value.events) && value.events.length >= MIN_SUBMISSION_EVENTS && value.events.length <= MAX_SUBMISSION_EVENTS
    && value.events.every(event => hasFields(event, ["side", "finish"])
      && SIDES.includes(event.side) && FINISHES.includes(event.finish));
  if (!valid) throw new PublicationRequestError("詳細対戦投稿の形式または所有者が不正です。");
  // キー順に依存しない同一投稿の再送判定に使用します。
  return {
    version: 1, "batch-id": value["batch-id"], "owner-id": value["owner-id"],
    "left-bey": { parts: value["left-bey"].parts }, "right-bey": { parts: value["right-bey"].parts },
    events: value.events.map(event => ({ side: event.side, finish: event.finish })), "created-at": value["created-at"],
  };
}

function encode(bytes) {
  return btoa(Array.from(new Uint8Array(bytes), byte => String.fromCharCode(byte)).join(""));
}

function decode(value) {
  return Uint8Array.from(atob(value), char => char.charCodeAt(0));
}

/** 既存のログイン利用者向け共通鍵を使用し、過去の鍵で暗号化された再送にも対応します。 */
export async function loadAnalysisKeys(token, projectId, fetcher = fetch) {
  const url = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(projectId)
    + "/databases/(default)/documents/private-config/private-data";
  const response = await fetcher(url, { headers: { authorization: "Bearer " + token } });
  if (!response.ok) throw new PublicationRequestError("詳細対戦分析の暗号鍵を取得できません。", 503);
  const fields = (await response.json()).fields;
  const activeId = fields?.["active-key-id"]?.stringValue;
  const keys = Object.fromEntries(Object.entries(fields?.keys?.mapValue?.fields ?? {})
    .map(([id, field]) => [id, field.stringValue]));
  if (!activeId || !Object.hasOwn(keys, activeId)) throw new PublicationRequestError("詳細対戦分析の暗号鍵が不足しています。", 503);
  return { "active-key-id": activeId, keys };
}

async function importKey(keys, id) {
  try {
    const secret = Object.hasOwn(keys.keys, id) && keys.keys[id];
    if (!secret) throw new Error("key missing");
    const bytes = decode(secret);
    if (bytes.length !== 32) throw new Error("key length");
    return await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  } catch {
    throw new PublicationRequestError("詳細対戦分析の暗号鍵が不正です。", 503);
  }
}

/** 1投稿の暗号化済みJSONを生成します。 */
export async function encryptAnalysisBatch(batch, keys) {
  const id = keys["active-key-id"];
  const key = await importKey(keys, id);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv },
    key, new TextEncoder().encode(JSON.stringify(batch)));
  return JSON.stringify({ version: 1, "private-data": {
    "key-id": id, iv: encode(iv), ciphertext: encode(ciphertext),
  } });
}

/** 旧一括暗号化アーカイブと投稿別暗号化JSONの復号処理を共通化します。 */
export async function decryptAnalysisPayload(data, keys) {
  if (!hasFields(data, ["key-id", "iv", "ciphertext"])) throw new PublicWorkerError("暗号化形式が不正です。");
  const key = await importKey(keys, data["key-id"]);
  const iv = decode(data.iv);
  const ciphertext = decode(data.ciphertext);
  if (iv.length !== 12 || ciphertext.length < 16) throw new PublicWorkerError("暗号化形式が不正です。");
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plaintext));
}

/** 共通の暗号化JSONを復号し、全シュートとバッチIDを照合します。 */
export async function decodeAnalysisBatch(stored, id, keys) {
  try {
    const data = stored["private-data"];
    if (stored.version !== 1 || !hasFields(stored, ["version", "private-data"])
      || !hasFields(data, ["key-id", "iv", "ciphertext"])) throw new Error("version");
    const batch = validateAnalysisBatch(await decryptAnalysisPayload(data, keys), "", true);
    if (id !== batch["batch-id"]) throw new Error("id");
    return batch;
  } catch {
    throw new PublicationRequestError("詳細対戦原本を検証できません。", 503);
  }
}

