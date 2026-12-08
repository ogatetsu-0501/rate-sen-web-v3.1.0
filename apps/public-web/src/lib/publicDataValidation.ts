import type {
  MonthlyTournamentData,
  MonthlyTournamentEntry,
  PublicTournamentAssetV2,
  PublicTournamentIndexEntry,
  NoticesData,
  PartsData,
  PublicPlayersData,
  PublicStatisticsData,
  PublicTournamentIndexData,
  RatingStateDocument,
} from "@shared/types";

import type { PublicDataBundle } from "./publicDataTypes";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function hasList(record: unknown, key: string): boolean {
  return isRecord(record) && Array.isArray(record[key]);
}

function isCachedRankingEntry(value: unknown): boolean {
  return isRecord(value) && typeof value["player-id"] === "string"
    && typeof value.rating === "number" && Number.isFinite(value.rating)
    && typeof value["rating-change"] === "number" && Number.isFinite(value["rating-change"]);
}

/** 保存結果の必須データは、通信で受け取った場合と同じ行検証を行います。 */
export function hasPublicCacheContainers(value: unknown): value is Omit<PublicDataBundle, "statistics"> & {
  statistics?: PublicStatisticsData | null;
} {
  if (!isRecord(value)) return false;
  const statistics = value.statistics;
  return isPublicPlayersData(value.players)
    && Array.isArray(value.ranking) && value.ranking.every(isCachedRankingEntry)
    && isPublishedRatingState(value["rating-state"])
    && isPublishedParts(value.parts)
    && isPublicTournamentIndex(value.tournaments)
    && isPublishedNotices(value.notices)
    && (statistics == null || (hasList(statistics, "tournaments") && hasList(statistics, "months")));
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

function isPublicTournamentIndexEntry(value: unknown): value is PublicTournamentIndexEntry {
  if (!isRecord(value)) return false;
  return typeof value["tournament-id"] === "string"
    && typeof value["tournament-name"] === "string"
    && typeof value["held-on"] === "string"
    && typeof value.month === "string"
    && isStringList(value["participant-ids"]) && isStringList(value["top-four"])
    && (value["asset-path"] === undefined || typeof value["asset-path"] === "string")
    && (value["created-by-uid"] === undefined || typeof value["created-by-uid"] === "string")
    && (value["owner-uid"] === undefined || typeof value["owner-uid"] === "string")
    && (value["manager-uids"] === undefined || isStringList(value["manager-uids"]));
}

function isPublicTournamentIndex(value: unknown): value is PublicTournamentIndexData {
  return isRecord(value)
    && typeof value.version === "number" && Number.isSafeInteger(value.version)
    && typeof value["generated-at"] === "string"
    && (value["publish-revision"] === undefined
      || (typeof value["publish-revision"] === "number" && Number.isSafeInteger(value["publish-revision"])))
    && Array.isArray(value.tournaments) && value.tournaments.every(isPublicTournamentIndexEntry);
}

export function parsePublicTournamentIndex(value: unknown): PublicTournamentIndexData {
  if (!isPublicTournamentIndex(value)) throw new Error("公開大会一覧の形式を確認できませんでした。");
  return value;
}

function hasDocumentHeader(value: Record<string, unknown>, timestamp: string): boolean {
  return typeof value.version === "number" && Number.isSafeInteger(value.version)
    && typeof value[timestamp] === "string";
}

export function isPublicPlayersData(value: unknown): value is PublicPlayersData {
  return isRecord(value) && hasDocumentHeader(value, "generated-at")
    && Array.isArray(value.players) && value.players.every(player => isRecord(player)
      && typeof player["player-id"] === "string"
      && typeof player["public-name"] === "string"
      && typeof player["is-active"] === "boolean");
}

export function isPublishedRatingState(value: unknown): value is RatingStateDocument {
  return isRecord(value) && hasDocumentHeader(value, "updated-at")
    && typeof value["last-tournament-id"] === "string" && isRecord(value.players)
    && Object.values(value.players).every(player => isRecord(player)
      && typeof player.rating === "number" && Number.isFinite(player.rating)
      && typeof player.deviation === "number" && Number.isFinite(player.deviation)
      && typeof player.volatility === "number" && Number.isFinite(player.volatility)
      && (player["last-participated-on"] === undefined || typeof player["last-participated-on"] === "string"));
}

export function isPublishedParts(value: unknown): value is PartsData {
  return isRecord(value) && hasDocumentHeader(value, "updated-at")
    && Array.isArray(value.categories) && value.categories.every(category => isRecord(category)
      && typeof category["type-id"] === "string" && typeof category.name === "string"
      && typeof category["sort-order"] === "number" && Number.isFinite(category["sort-order"])
      && typeof category.enabled === "boolean"
      && (category["next-part-number"] === undefined
        || (typeof category["next-part-number"] === "number" && Number.isFinite(category["next-part-number"]))))
    && Array.isArray(value.parts) && value.parts.every(part => isRecord(part)
      && typeof part["part-id"] === "string" && typeof part["type-id"] === "string"
      && typeof part["part-name-id"] === "string" && typeof part.name === "string"
      && typeof part.enabled === "boolean");
}

export function isPublishedNotices(value: unknown): value is NoticesData {
  return isRecord(value) && hasDocumentHeader(value, "generated-at")
    && Array.isArray(value.notices) && value.notices.every(notice => isRecord(notice)
      && ["notice-id", "published-on", "title", "url", "created-at", "updated-at"]
        .every(key => typeof notice[key] === "string"));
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
    && Array.isArray(entry.matches) && entry.matches.every(isPublicMatchRow)
    && Array.isArray(entry.ratings) && entry.ratings.every(isPublicRatingRow);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function hasFiniteFields(row: Record<string, unknown>, keys: string[]): boolean {
  return keys.every(key => isFiniteNumber(row[key]));
}

function isStatisticsMetricRow(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && typeof value.key === "string" && typeof value.name === "string"
    && hasFiniteFields(value, ["adoption-count", "adoption-denominator", "adoption-rate", "wins", "losses", "match-count"])
    && (value["win-rate"] === null || isFiniteNumber(value["win-rate"]))
    && ["overall-adoption-count", "overall-adoption-denominator", "overall-adoption-rate",
      "usage-count", "usage-denominator", "usage-share"].every(key => value[key] === undefined || isFiniteNumber(value[key]))
    && (value["usage-label"] === undefined || typeof value["usage-label"] === "string");
}

function isStatisticsCustomRow(value: unknown): boolean {
  return isStatisticsMetricRow(value) && isStringList(value.parts)
    && isFiniteNumber(value["adoption-delta"])
    && (value["win-rate-delta"] === null || isFiniteNumber(value["win-rate-delta"]));
}

function isStatisticsPart(value: unknown): boolean {
  return isRecord(value)
    && typeof value.key === "string" && ["lock-chip", "blade", "assist-blade", "over-blade", "ratchet", "bit"].includes(value.key)
    && typeof value.label === "string" && typeof value["denominator-label"] === "string"
    && isFiniteNumber(value["sort-order"])
    && Array.isArray(value.rows) && value.rows.every(isStatisticsMetricRow)
    && (value["sub-rows"] === undefined
      || (Array.isArray(value["sub-rows"]) && value["sub-rows"].every(isStatisticsMetricRow)));
}

function isStatisticsCustom(value: unknown): boolean {
  return isRecord(value) && typeof value.type === "string" && ["blade-bit", "blade-ratchet", "blade-ratchet-bit"].includes(value.type)
    && typeof value.label === "string"
    && hasFiniteFields(value, ["top-limit", "average-adoption-rate"])
    && (value["overall-win-rate"] === null || isFiniteNumber(value["overall-win-rate"]))
    && Array.isArray(value.ranking) && value.ranking.every(isStatisticsCustomRow)
    && Array.isArray(value.scatter) && value.scatter.every(isStatisticsCustomRow);
}

function isStatisticsPeriod(period: unknown, scope: string): boolean {
  return isRecord(period) && period["scope-type"] === scope
    && typeof period["scope-key"] === "string" && typeof period.label === "string"
    && hasFiniteFields(period, ["participant-entry-count", "registered-entry-count", "registered-bey-count",
      "coverage-rate", "match-count"])
    && Array.isArray(period.parts) && period.parts.every(isStatisticsPart)
    && Array.isArray(period.customs) && period.customs.every(isStatisticsCustom);
}

export function isPublishedStatistics(value: unknown): value is PublicStatisticsData {
  if (!isRecord(value) || !isRecord(value.settings)) return false;
  return hasDocumentHeader(value, "generated-at")
    && hasFiniteFields(value.settings, ["tournament", "month", "cumulative"])
    && Array.isArray(value.tournaments) && value.tournaments.every(period => isStatisticsPeriod(period, "tournament"))
    && Array.isArray(value.months) && value.months.every(period => isStatisticsPeriod(period, "month"))
    && (value.cumulative === null || isStatisticsPeriod(value.cumulative, "cumulative"));
}

export function parseMonthlyTournamentData(value: unknown, month: string): MonthlyTournamentData {
  if (!isRecord(value) || value.month !== month || !hasDocumentHeader(value, "generated-at")
    || !isRecord(value.tournaments) || !hasEncryptedPayload(value["private-data"])) {
    throw new Error("公開月別大会データの形式を確認できませんでした。");
  }
  // 各大会の内容は利用するときに照合します。月内の全大会はここでは再検査しません。
  return value as unknown as MonthlyTournamentData;
}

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

