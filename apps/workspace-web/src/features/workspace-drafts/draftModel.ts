import { isNonNegativePublicationRevision } from "@shared/publicationRevision.mjs";
import type { PlayerRecord } from "@shared/types";
import type { DraftCleanupResult, DraftMetadata, MasterDraftCollection, MasterDraftDocument, MasterDraftValue, StoredMasterDraft, DraftTargetKeyInput, DraftRebaseInput } from "./types";

const MAX_PAYLOAD_BYTES = 700_000;
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const MASTER_DRAFT_COLLECTION_BY_KIND = {
  player: "player-drafts", notice: "notice-drafts", parts: "parts-drafts",
} as const satisfies {
  [Kind in MasterDraftValue["kind"]]: Extract<MasterDraftCollection, `${Kind}-drafts`>;
};

/** 一時保存の区分は内容から決まり、呼び出し側では別に指定しません。 */
export function masterDraftCollectionFor(value: MasterDraftValue): MasterDraftCollection {
  return MASTER_DRAFT_COLLECTION_BY_KIND[value.kind];
}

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
    && isNonNegativePublicationRevision(document["base-revision"])
    && (document["base-target-key"] === undefined || (typeof document["base-target-key"] === "string" && /^[a-f0-9]{64}$/.test(document["base-target-key"])))
    && typeof document["draft-token"] === "string" && !!document["draft-token"]
    && typeof document["saved-at"] === "string" && Number.isFinite(Date.parse(document["saved-at"]))
    && typeof document.payload === "string";
}

/** 通常保存は同じ内容なら再書込せず、公開予約では現行トークンを照合して更新します。 */
export function resolveDraftWrite<T extends DraftMetadata>(
  existing: T | undefined, next: T, expectedToken?: string, intent: "save" | "reserve-publication" = "save",
): T {
  if (existing) {
    const isSame = existing.payload === next.payload && existing["base-revision"] === next["base-revision"]
      && existing["base-target-key"] === next["base-target-key"];
    if (isSame && intent === "save") return existing;
    const hasCurrentToken = !!expectedToken && existing["draft-token"] === expectedToken;
    if (!hasCurrentToken) {
      throw new Error(isSame ? "一時保存が更新されています。再読み込みしてください。"
        : "別端末の一時保存があります。復元してから再度保存してください。");
    }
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

/** 削除や公開ロック変更前に、取得時のトークン・基準版・対象の比較値・本文・保存日時を照合します。 */
export function draftCleanupDecision(value: unknown, id: string, expected: DraftMetadata): DraftCleanupResult {
  if (value === undefined) return "missing";
  if (!isDraftMetadata(value, id)) return "changed";
  const isSame = value["draft-token"] === expected["draft-token"]
    && value["base-revision"] === expected["base-revision"]
    && value["base-target-key"] === expected["base-target-key"]
    && value.payload === expected.payload
    && value["saved-at"] === expected["saved-at"];
  return isSame ? "deleted" : "changed";
}


/** 大会は編集revision、お知らせは対象1件、パーツはマスター全体の比較値を保存します。 */
export async function draftTargetKey(input: DraftTargetKeyInput): Promise<string> {
  const { kind, id, base } = input;
  let target: unknown;
  if (kind === "tournament-drafts") {
    const tournament = base.data.tournaments.find(bundle => bundle.tournament["tournament-id"] === id)?.tournament;
    target = tournament ? ["tournament", id, tournament.revision] : ["missing", id];
  } else if (kind === "notice-drafts") {
    const notice = base.data.notices.find(item => item["notice-id"] === id);
    target = notice ? ["notice", id, notice["published-on"], notice.title, notice.url, notice["created-at"], notice["updated-at"]] : ["missing", id];
  } else if (kind === "parts-drafts") {
    target = base.parts;
  } else {
    throw new Error("選手の照合には確定選手の比較値を使用してください。");
  }
  const bytes = new TextEncoder().encode(JSON.stringify(target));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
}

/** 確定前の下書きだけ、編集対象が変わっていない場合に限り基準を更新できます。 */
export function assertDraftRebase(input: DraftRebaseInput): void {
  const { draft, revision, targetKey, isPlayerBaseMatching } = input;
  const previous = draft.document["base-revision"];
  if (previous === revision) return;
  if (revision < previous || draft["is-publishing"] || draft["commit-started"]) {
    throw new Error("確定開始済みまたは基準が不正な下書きです。内容を保持しています。");
  }
  const isMatching = draft["draft-kind"] === "player-drafts" ? !!isPlayerBaseMatching
    : !!targetKey && draft.document["base-target-key"] === targetKey;
  if (!isMatching) throw new Error("同じ編集対象が変更されたか、比較情報がありません。一時保存は保持しています。");
}
