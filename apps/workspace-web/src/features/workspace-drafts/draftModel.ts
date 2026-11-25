import type { PlayerRecord } from "@shared/types";
import type { DraftCleanupResult, DraftMetadata, MasterDraftCollection, MasterDraftDocument, MasterDraftValue, StoredMasterDraft } from "./types";

const MAX_PAYLOAD_BYTES = 700_000;
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

/** Firestoreの1ドキュメント上限に余裕を持たせます。 */
export function serializeDraft(value: unknown): string {
  const payload = JSON.stringify(value);
  if (!payload) throw new Error("一時保存内容が空です。");
  const isTooLarge = new TextEncoder().encode(payload).byteLength > MAX_PAYLOAD_BYTES;
  if (isTooLarge) throw new Error("一時保存データが700KBを超えています。");
  return payload;
}

export function isDraftMetadata(value: unknown, id: string): value is DraftMetadata {
  const document = value as DraftMetadata;
  return !!document && document.version === 1 && ID_PATTERN.test(id)
    && Number.isSafeInteger(document["base-revision"]) && document["base-revision"] >= 0
    && typeof document["draft-token"] === "string" && !!document["draft-token"]
    && typeof document["saved-at"] === "string" && Number.isFinite(Date.parse(document["saved-at"]))
    && typeof document.payload === "string";
}

/** 同じ内容は再保存不要。別端末による更新や削除を上書きしません。 */
export function resolveDraftWrite<T extends DraftMetadata>(existing: T | undefined, next: T, expectedToken?: string): T {
  if (existing) {
    const isSame = existing.payload === next.payload && existing["base-revision"] === next["base-revision"];
    if (isSame) return existing;
    const canReplace = !!expectedToken && existing["draft-token"] === expectedToken;
    if (!canReplace) throw new Error("別端末の一時保存があります。復元してから再度保存してください。");
  } else if (expectedToken) {
    throw new Error("一時保存が削除されています。最新の公開情報を確認してください。");
  }
  return next;
}

/** 許可項目だけ保存します。パスワード・トークンは保存しません。 */
export function draftPlayerRecord(player: PlayerRecord): PlayerRecord {
  const result: PlayerRecord = {
    "management-id": player["management-id"], "player-name": player["player-name"],
    "is-anonymous": player["is-anonymous"], "login-id": player["login-id"],
    "firebase-uid": player["firebase-uid"], "is-active": player["is-active"],
    "is-rating-participant": player["is-rating-participant"], "is-login-enabled": player["is-login-enabled"],
    "created-at": player["created-at"], "updated-at": player["updated-at"],
  };
  if (player["created-by-uid"]) result["created-by-uid"] = player["created-by-uid"];
  return result;
}

/** 保存時の確定選手と比較し、他管理者の確定変更やID衝突を検出します。 */
export function playerDraftBaseKey(player: PlayerRecord | undefined): string {
  return player ? JSON.stringify(draftPlayerRecord(player)) : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function hasStrings(value: Record<string, unknown>, keys: string[]): boolean {
  return keys.every(key => typeof value[key] === "string");
}

/** 保存先とペイロードの種類・IDが一致することを復元前に確認します。 */
export function parseMasterDraft(value: unknown, id: string, collection: MasterDraftCollection): StoredMasterDraft {
  const document = value as MasterDraftDocument;
  if (!isDraftMetadata(document, id) || document["record-id"] !== id) throw new Error("一時保存情報が不正です。");
  const parsed: unknown = JSON.parse(document.payload);
  if (!isRecord(parsed)) throw new Error("一時保存内容が不正です。");
  let isValid = false;
  if (collection === "player-drafts") {
    const player = parsed.player;
    isValid = parsed.kind === "player" && typeof parsed["base-player-key"] === "string"
      && (player === null || (isRecord(player) && player["management-id"] === id
        && hasStrings(player, ["player-name", "login-id", "firebase-uid", "created-at", "updated-at"])
        && ["is-anonymous", "is-active", "is-rating-participant", "is-login-enabled"].every(key => typeof player[key] === "boolean")
        && (!("created-by-uid" in player) || typeof player["created-by-uid"] === "string")
        && Object.keys(player).every(key => ["management-id", "player-name", "login-id", "firebase-uid", "created-at", "updated-at", "created-by-uid", "is-anonymous", "is-active", "is-rating-participant", "is-login-enabled"].includes(key))));
  } else if (collection === "notice-drafts") {
    const notice = parsed.notice;
    isValid = parsed.kind === "notice" && (notice === null || (isRecord(notice)
      && notice["notice-id"] === id && hasStrings(notice, ["published-on", "title", "url", "created-at", "updated-at"])));
  } else {
    const parts = parsed.parts;
    isValid = parsed.kind === "parts" && id === "master" && isRecord(parts)
      && typeof parts.version === "number" && typeof parts["updated-at"] === "string"
      && Array.isArray(parts.categories) && parts.categories.every(category => isRecord(category)
        && hasStrings(category, ["type-id", "name"]) && typeof category["sort-order"] === "number" && typeof category.enabled === "boolean")
      && Array.isArray(parts.parts) && parts.parts.every(part => isRecord(part)
        && hasStrings(part, ["part-id", "type-id", "part-name-id", "name"]) && typeof part.enabled === "boolean");
  }
  if (!isValid) throw new Error("一時保存内容が不正です。");
  return { document, value: parsed as unknown as MasterDraftValue };
}

/** R2確定後の削除判定。トークンだけでなく基準版と内容も比較します。 */
export function draftCleanupDecision(value: unknown, id: string, expected: DraftMetadata): DraftCleanupResult {
  if (value === undefined) return "missing";
  if (!isDraftMetadata(value, id)) return "changed";
  const isSame = value["draft-token"] === expected["draft-token"]
    && value["base-revision"] === expected["base-revision"]
    && value.payload === expected.payload
    && value["saved-at"] === expected["saved-at"];
  return isSame ? "deleted" : "changed";
}
