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

const CACHE_KEY = "rate-sen-static-public-data-v6";
const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000;
const monthlyCache = new Map<string, Promise<MonthlyTournamentData>>();
const tournamentAssetCache = new Map<string, Promise<PublicTournamentAssetV2>>();

export interface DerivedRankingEntry {
  "player-id": string;
  rating: number;
  "rating-change": number;
}

export interface PublicDataBundle {
  players: PublicPlayersData;
  ranking: DerivedRankingEntry[];
  "rating-state": RatingStateDocument;
  parts: PartsData;
  tournaments: PublicTournamentIndexData;
  notices: NoticesData;
  statistics: PublicStatisticsData;
}

interface PublicDataCache {
  "cached-at": number;
  data: PublicDataBundle;
}

export function emptyStatisticsData(): PublicStatisticsData {
  return {
    version: 1,
    "generated-at": "",
    settings: { tournament: 10, month: 10, cumulative: 10 },
    tournaments: [],
    months: [],
    cumulative: null,
  };
}

function dataSiteBaseUrl(): string {
  return (import.meta.env.VITE_DATA_SITE_BASE_URL ?? "").replace(/\/$/, "");
}

function cacheTtlMs(): number {
  const configuredValue = Number(import.meta.env.VITE_PUBLIC_DATA_CACHE_TTL_MS);
  return Number.isFinite(configuredValue) && configuredValue > 0
    ? configuredValue
    : DEFAULT_CACHE_TTL_MS;
}

async function fetchJson<T>(path: string): Promise<T> {
  const response = await fetch(`${dataSiteBaseUrl()}${path}`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`公開データを取得できませんでした (${response.status})。`);
  }
  return response.json() as Promise<T>;
}


function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function hasList(record: unknown, key: string): boolean {
  return isRecord(record) && Array.isArray(record[key]);
}

/** セッション外で保存されたキャッシュは、画面が使う主要コンテナを照合してから利用します。 */
function hasPublicCacheContainers(value: unknown): value is Omit<PublicDataBundle, "statistics"> & {
  statistics?: PublicStatisticsData | null;
} {
  if (!isRecord(value)) return false;
  const rating = value["rating-state"];
  const statistics = value.statistics;
  return hasList(value.players, "players")
    && Array.isArray(value.ranking)
    && isRecord(rating) && isRecord(rating.players)
    && hasList(value.parts, "parts") && hasList(value.parts, "categories")
    && hasList(value.tournaments, "tournaments")
    && hasList(value.notices, "notices")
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

function parsePublicTournamentIndex(value: unknown): PublicTournamentIndexData {
  if (!isPublicTournamentIndex(value)) throw new Error("公開大会一覧の形式を確認できませんでした。");
  return value;
}

function hasDocumentHeader(value: Record<string, unknown>, timestamp: string): boolean {
  return typeof value.version === "number" && Number.isSafeInteger(value.version)
    && typeof value[timestamp] === "string";
}

function isPublicPlayersData(value: unknown): value is PublicPlayersData {
  return isRecord(value) && hasDocumentHeader(value, "generated-at")
    && Array.isArray(value.players) && value.players.every(player => isRecord(player)
      && typeof player["player-id"] === "string"
      && typeof player["public-name"] === "string"
      && typeof player["is-active"] === "boolean");
}

function isPublishedRatingState(value: unknown): value is RatingStateDocument {
  return isRecord(value) && hasDocumentHeader(value, "updated-at")
    && typeof value["last-tournament-id"] === "string" && isRecord(value.players)
    && Object.values(value.players).every(player => isRecord(player)
      && typeof player.rating === "number" && Number.isFinite(player.rating)
      && typeof player.deviation === "number" && Number.isFinite(player.deviation)
      && typeof player.volatility === "number" && Number.isFinite(player.volatility)
      && (player["last-participated-on"] === undefined || typeof player["last-participated-on"] === "string"));
}

function isPublishedParts(value: unknown): value is PartsData {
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

function isPublishedNotices(value: unknown): value is NoticesData {
  return isRecord(value) && hasDocumentHeader(value, "generated-at")
    && Array.isArray(value.notices) && value.notices.every(notice => isRecord(notice)
      && ["notice-id", "published-on", "title", "url", "created-at", "updated-at"]
        .every(key => typeof notice[key] === "string"));
}

function fetchPublicDocument<T>(path: string, label: string, isValid: (value: unknown) => value is T): Promise<T> {
  return fetchJson<unknown>(path).then(value => {
    if (!isValid(value)) throw new Error(`${label}の形式を確認できませんでした。`);
    return value;
  });
}

function hasEncryptedPayload(value: unknown): boolean {
  return isRecord(value) && typeof value["key-id"] === "string"
    && typeof value.iv === "string" && typeof value.ciphertext === "string";
}

function hasTournamentDetailContainers(entry: unknown, heldOn: string): entry is MonthlyTournamentEntry {
  return isRecord(entry) && entry["held-on"] === heldOn
    && isStringList(entry["participant-ids"])
    && Array.isArray(entry.matches) && Array.isArray(entry.ratings);
}

function isPublishedStatistics(value: unknown): value is PublicStatisticsData {
  const isPeriod = (period: unknown): boolean =>
    isRecord(period) && typeof period["scope-key"] === "string" && typeof period.label === "string"
      && Array.isArray(period.parts) && period.parts.every(section => hasList(section, "rows"))
      && Array.isArray(period.customs) && period.customs.every(group => hasList(group, "ranking") && hasList(group, "scatter"));
  if (!isRecord(value) || !isRecord(value.settings)) return false;
  const settings = value.settings;
  return hasDocumentHeader(value, "generated-at")
    && ["tournament", "month", "cumulative"].every(key => typeof settings[key] === "number")
    && Array.isArray(value.tournaments) && value.tournaments.every(isPeriod)
    && Array.isArray(value.months) && value.months.every(isPeriod)
    && (value.cumulative === null || isPeriod(value.cumulative));
}

function parseMonthlyTournamentData(value: unknown, month: string): MonthlyTournamentData {
  if (!isRecord(value) || value.month !== month || !hasDocumentHeader(value, "generated-at")
    || !isRecord(value.tournaments) || !hasEncryptedPayload(value["private-data"])) {
    throw new Error("公開月別大会データの形式を確認できませんでした。");
  }
  // 各大会の内容は利用するときに照合します。月内の全大会はここでは再検査しません。
  return value as unknown as MonthlyTournamentData;
}

function hasPublicTournamentAsset(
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

export function readPublicDataCache(): PublicDataCache | null {
  try {
    const serialized = localStorage.getItem(CACHE_KEY);
    if (!serialized) {
      return null;
    }
    const parsed: unknown = JSON.parse(serialized);
    if (!isRecord(parsed)) return null;
    const cachedAt = parsed["cached-at"];
    if (typeof cachedAt !== "number" || !Number.isFinite(cachedAt) || cachedAt < 0 || !hasPublicCacheContainers(parsed.data)) {
      return null;
    }
    const data = { ...parsed.data, statistics: parsed.data.statistics ?? emptyStatisticsData() };
    return { "cached-at": cachedAt, data };
  } catch {
    return null;
  }
}

export function isPublicDataCacheFresh(cache: PublicDataCache): boolean {
  return Date.now() - cache["cached-at"] < cacheTtlMs();
}

/** 月別大会JSONは同じ画面内で重複取得せず、失敗したPromiseは再試行できるよう破棄します。 */
export function loadMonthlyTournamentData(month: string): Promise<MonthlyTournamentData> {
  const existing = monthlyCache.get(month);
  if (existing) {
    return existing;
  }
  const request = fetchJson<unknown>(
    `/data/tournaments/${encodeURIComponent(month)}.json`,
  ).then(data => parseMonthlyTournamentData(data, month)).catch((error: unknown) => {
    monthlyCache.delete(month);
    throw error;
  });
  monthlyCache.set(month, request);
  return request;
}

/**
 * Cloudflare版の大会JSONは個別にキャッシュします。
 * 一覧が指定するパスを検証し、別ドメインや不正なパスの取得を防止します。
 */
export function loadTournamentAssetV2(index: PublicTournamentIndexEntry): Promise<PublicTournamentAssetV2> {
  const path = index["asset-path"] ?? "";
  const hasSafePath = /^\/data\/tournaments\/\d{4}-\d{2}\/[a-zA-Z0-9_-]{1,128}\.json$/.test(path);
  const expectedPath = `/data/tournaments/${index.month}/${index["tournament-id"]}.json`;
  if (!hasSafePath || path !== expectedPath) {
    return Promise.reject(new Error("公開大会JSONのパスが不正です。"));
  }

  const cached = tournamentAssetCache.get(path);
  if (cached) {
    return cached;
  }
  const request = fetchJson<unknown>(path).then((asset) => {
    if (!hasPublicTournamentAsset(asset, index)) {
      throw new Error("公開大会JSONと一覧の内容が一致しません。");
    }
    return asset;
  }).catch((error: unknown) => {
    tournamentAssetCache.delete(path);
    throw error;
  });
  tournamentAssetCache.set(path, request);
  return request;
}

async function latestRatingChanges(
  tournaments: PublicTournamentIndexData,
): Promise<Map<string, number>> {
  const latest = tournaments.tournaments.at(0);
  if (!latest) {
    return new Map();
  }
  const tournament = await loadTournamentDetail(latest);
  return new Map(
    tournament?.ratings.map((rating) => [rating["player-id"], rating["rating-change"]]) ?? [],
  );
}

/**
 * ranking.jsonは持たず、rating-state.jsonを正本として画面用ランキングを組み立てます。
 * 前回比だけは最新大会の月別JSONから参照します。
 */
export async function refreshPublicData(): Promise<PublicDataBundle> {
  monthlyCache.clear();
  tournamentAssetCache.clear();
  const [players, ratingState, parts, tournaments, noticesData, statistics] = await Promise.all([
    fetchPublicDocument("/data/players.json", "公開選手一覧", isPublicPlayersData),
    fetchPublicDocument("/data/rating-state.json", "公開レート", isPublishedRatingState),
    fetchPublicDocument("/data/parts.json", "公開パーツ一覧", isPublishedParts),
    fetchJson<unknown>("/data/tournaments/index.json").then(parsePublicTournamentIndex),
    fetchPublicDocument("/data/notices.json", "公開お知らせ", isPublishedNotices),
    fetchPublicDocument("/data/statistics.json", "公開統計", isPublishedStatistics).catch(() => emptyStatisticsData()),
  ]);
  const changes = await latestRatingChanges(tournaments);
  const ranking: DerivedRankingEntry[] = Object.entries(ratingState.players)
    .sort(([leftId, left], [rightId, right]) => {
      return right.rating - left.rating || leftId.localeCompare(rightId);
    })
    .map(([playerId, state]) => ({
      "player-id": playerId,
      rating: Math.round(state.rating * 10) / 10,
      "rating-change": changes.get(playerId) ?? 0,
    }));

  const data: PublicDataBundle = {
    players,
    ranking,
    "rating-state": ratingState,
    parts,
    tournaments,
    notices: noticesData,
    statistics,
  };
  localStorage.setItem(
    CACHE_KEY,
    JSON.stringify({ "cached-at": Date.now(), data } satisfies PublicDataCache),
  );
  return data;
}

/**
 * 大会履歴・ランキング共通の読込口です。
 * v2は大会ごとのJSONを取得し、v1は従来の月別JSONへフォールバックします。
 */
export async function loadTournamentDetail(index: PublicTournamentIndexEntry): Promise<MonthlyTournamentEntry> {
  if (index["asset-path"]) {
    const asset = await loadTournamentAssetV2(index);
    return asset["public-data"];
  }

  const monthlyData = await loadMonthlyTournamentData(index.month);
  const tournament = monthlyData.tournaments[index["tournament-id"]];
  if (!tournament) {
    throw new Error("大会詳細が月別データに見つかりませんでした。");
  }
  if (!hasTournamentDetailContainers(tournament, index["held-on"])) {
    throw new Error("月別データの大会詳細が一覧と一致しません。");
  }
  return tournament;
}
