import type {
  MonthlyTournamentData,
  MonthlyTournamentEntry,
  PublicTournamentAssetV2,
  PublicTournamentIndexEntry,
} from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

function hasEncryptedPayload(value: unknown): boolean {
  return isRecord(value) && typeof value["key-id"] === "string"
    && typeof value.iv === "string" && typeof value.ciphertext === "string";
}

function isPublicMatchRow(value: unknown): boolean {
  return isRecord(value)
    && ["match-id", "player-1-id", "player-2-id", "group", "round"]
      .every(key => typeof value[key] === "string")
    && (value.phase === "qualifying" || value.phase === "final")
    && typeof value["match-order"] === "number" && Number.isFinite(value["match-order"])
    && typeof value["is-forfeit"] === "boolean";
}

function isPublicRatingRow(value: unknown): boolean {
  return isRecord(value) && typeof value["player-id"] === "string"
    && typeof value.rating === "number" && Number.isFinite(value.rating)
    && typeof value["rating-change"] === "number" && Number.isFinite(value["rating-change"]);
}

export function hasTournamentDetailContainers(entry: unknown, heldOn: string): entry is MonthlyTournamentEntry {
  return isRecord(entry) && entry["held-on"] === heldOn
    && isStringList(entry["participant-ids"])
    // 古い配信で未収録なら順位なし。収録済みなら画面で扱う選手ID列であることを確認します。
    && (entry["placement-player-ids"] === undefined || isStringList(entry["placement-player-ids"]))
    && Array.isArray(entry.matches) && entry.matches.every(isPublicMatchRow)
    && Array.isArray(entry.ratings) && entry.ratings.every(isPublicRatingRow);
}

/** 個別大会の版・対象と、公開行・暗号化容器の構造を照合します。 */
export function hasPublicTournamentAsset(
  asset: unknown, index: PublicTournamentIndexEntry,
): asset is PublicTournamentAssetV2 {
  if (!isRecord(asset)) return false;
  const entry = asset["public-data"];
  return asset.version === 2
    && asset["tournament-id"] === index["tournament-id"]
    && asset["held-on"] === index["held-on"]
    && typeof asset.revision === "number" && Number.isSafeInteger(asset.revision)
    && hasTournamentDetailContainers(entry, index["held-on"])
    && hasEncryptedPayload(asset["private-data"]);
}

export function parseMonthlyTournamentData(value: unknown, month: string): MonthlyTournamentData {
  const hasMatchingMetadata = isRecord(value) && value.month === month
    && Number.isSafeInteger(value.version) && typeof value["generated-at"] === "string";
  const hasMonthlyContainers = hasMatchingMetadata
    && isRecord(value.tournaments) && hasEncryptedPayload(value["private-data"]);
  if (!hasMonthlyContainers) {
    throw new Error("公開月別大会データの形式を確認できませんでした。");
  }
  // 各大会の内容は利用するときに照合します。月内の全大会はここでは再検査しません。
  return value as unknown as MonthlyTournamentData;
}
