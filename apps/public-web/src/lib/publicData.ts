import { isPublishedParts } from "@shared/publishedPartsValidation";
import { hasPublicTournamentAsset, hasTournamentDetailContainers, parseMonthlyTournamentData } from "@shared/publishedTournamentAssetValidation";
import { isPublishedNotices } from "@shared/publishedNoticesValidation";
import { fetchPublishedDataResponse, fetchRequiredPublishedJson } from "@shared/publishedDataFetch";
import type {
  MonthlyTournamentData, MonthlyTournamentEntry, PublicStatisticsData, PublicTournamentAssetV2,
  PublicTournamentIndexData, PublicTournamentIndexEntry,
} from "@shared/types";
import { withPublicReadDeadline } from "./publicReadDeadline";
import type { DerivedRankingEntry, PublicDataBundle, PublicDataCache } from "./publicDataTypes";
import {
  hasPublicCacheContainers, isRecord,
  isPublicPlayersData, isPublishedRatingState, isPublishedStatistics,
  parsePublicTournamentIndex,
} from "./publicDataValidation";

export type { DerivedRankingEntry, PublicDataBundle } from "./publicDataTypes";

let refreshRequest: Promise<PublicDataBundle> | undefined;
let statisticsRetryRequest: { source: string | null; promise: Promise<PublicStatisticsData | undefined> } | undefined;

const CACHE_KEY = "rate-sen-static-public-data-v6";
const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000;
const monthlyCache = new Map<string, Promise<MonthlyTournamentData>>();
const tournamentAssetCache = new Map<string, Promise<PublicTournamentAssetV2>>();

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

function cacheTtlMs(): number {
  const configuredValue = Number(import.meta.env.VITE_PUBLIC_DATA_CACHE_TTL_MS);
  return Number.isFinite(configuredValue) && configuredValue > 0
    ? configuredValue
    : DEFAULT_CACHE_TTL_MS;
}

function fetchJson(path: string): Promise<unknown> {
  return withPublicReadDeadline("公開データ", signal =>
    fetchRequiredPublishedJson(import.meta.env.VITE_DATA_SITE_BASE_URL, path, "公開データ", signal),
  );
}

function fetchPublicDocument<T>(path: string, label: string, isValid: (value: unknown) => value is T): Promise<T> {
  return fetchJson(path).then(value => {
    if (!isValid(value)) throw new Error(`${label}の形式を確認できませんでした。`);
    return value;
  });
}

let playersRequest: Promise<PublicDataBundle["players"]> | undefined;

/** 同時取得だけを共有し、名簿単独では公開版の保存時刻を変更しない。 */
export function loadPublicPlayers(): Promise<PublicDataBundle["players"]> {
  playersRequest ??= fetchPublicDocument("/data/players.json", "公開選手一覧", isPublicPlayersData)
    .finally(() => { playersRequest = undefined; });
  return playersRequest;
}

let noticesRequest: Promise<PublicDataBundle["notices"]> | undefined;

/** 一覧と全体取得が重なる間だけ共有し、失敗後の再試行は妨げない。 */
export function loadPublicNotices(): Promise<PublicDataBundle["notices"]> {
  noticesRequest ??= fetchPublicDocument("/data/notices.json", "公開お知らせ", isPublishedNotices)
    .finally(() => { noticesRequest = undefined; });
  return noticesRequest;
}

function loadPublishedStatistics(): Promise<PublicStatisticsData | undefined> {
  return withPublicReadDeadline("公開データ", async signal => {
    const response = await fetchPublishedDataResponse(import.meta.env.VITE_DATA_SITE_BASE_URL, "/data/statistics.json", signal);
    // 統計を配信していない旧サイトの404は従来どおり未公開として扱います。
    if (response.status === 404) return emptyStatisticsData();
    if (!response.ok) return undefined;
    const value: unknown = await response.json();
    return isPublishedStatistics(value) ? value : undefined;
  });
}

function readCacheSource(): string | null {
  try {
    return localStorage.getItem(CACHE_KEY);
  } catch {
    return null;
  }
}

export function readPublicDataCache(): PublicDataCache | null {
  return parsePublicDataCache(readCacheSource());
}

function parsePublicDataCache(serialized: string | null): PublicDataCache | null {
  try {
    if (!serialized) {
      return null;
    }
    const parsed: unknown = JSON.parse(serialized);
    if (!isRecord(parsed)) return null;
    const cachedAt = parsed["cached-at"];
    const hasValidCacheTimestamp = typeof cachedAt === "number"
      && Number.isFinite(cachedAt) && cachedAt >= 0;
    if (!hasValidCacheTimestamp || !hasPublicCacheContainers(parsed.data)) {
      return null;
    }
    const { statistics, statisticsUnavailable, ...cachedData } = parsed.data;
    // 古いキャッシュに統計がない場合は、配信済みの空統計と区別して統計だけを取得する。
    const data: PublicDataBundle = {
      ...cachedData,
      statistics: statistics ?? emptyStatisticsData(),
      ...(statistics == null || statisticsUnavailable === true ? { statisticsUnavailable: true } : {}),
    };
    return { "cached-at": cachedAt, data };
  } catch {
    return null;
  }
}

function writePublicDataCache(cache: PublicDataCache, expectedSource: string | null): void {
  try {
    const serialized = JSON.stringify(cache);
    // 同じ保存時刻でも別タブが更新できるため、書き込む直前に元の内容と照合する。
    if (localStorage.getItem(CACHE_KEY) === expectedSource) localStorage.setItem(CACHE_KEY, serialized);
  } catch {
    // 端末側で保存できなくても、確認済みの公開データはそのまま表示します。
  }
}

export function withPublicStatistics(data: PublicDataBundle, statistics: PublicStatisticsData): PublicDataBundle {
  const { statisticsUnavailable: _unavailable, ...availableData } = data;
  return { ...availableData, statistics };
}

/** 統計だけ再試行し、全体更新と重なった場合は進行中の取得を使います。 */
export function retryPublicStatistics(): Promise<PublicStatisticsData | undefined> {
  if (statisticsRetryRequest) return statisticsRetryRequest.promise;
  if (refreshRequest) {
    return refreshRequest.then(data => data.statisticsUnavailable ? undefined : data.statistics, () => undefined);
  }
  const source = readCacheSource();
  const promise = loadPublishedStatistics().catch(() => undefined).then(statistics => {
    if (!statistics) return undefined;
    const saveStatistics = () => {
      const cache = parsePublicDataCache(source);
      if (cache) writePublicDataCache({ ...cache, data: withPublicStatistics(cache.data, statistics) }, source);
    };
    if (refreshRequest) {
      // 全体更新の成功時はそちらが保存する。失敗した場合だけ統計を既存キャッシュに反映する。
      // 全体更新もこの統計Promiseを待つため、ここでは全体更新を待たない。
      void refreshRequest.catch(() => {
        if (!refreshRequest) saveStatistics();
      });
    } else {
      saveStatistics();
    }
    return statistics;
  }).finally(() => { statisticsRetryRequest = undefined; });
  statisticsRetryRequest = { source, promise };
  return promise;
}

export function isPublicDataCacheFresh(cache: PublicDataCache): boolean {
  const ageMs = Date.now() - cache["cached-at"];
  return ageMs >= 0 && ageMs < cacheTtlMs();
}

/** 月別大会JSONは同じ画面内で重複取得せず、失敗したPromiseは再試行できるよう破棄します。 */
export function loadMonthlyTournamentData(month: string): Promise<MonthlyTournamentData> {
  const existing = monthlyCache.get(month);
  if (existing) {
    return existing;
  }
  const request = fetchJson(
    `/data/tournaments/${encodeURIComponent(month)}.json`,
  ).then(data => parseMonthlyTournamentData(data, month)).catch((error: unknown) => {
    if (monthlyCache.get(month) === request) monthlyCache.delete(month);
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

  // 同一月内で日付を修正してもURLは変わらないため、一覧で照合した開催日も区別します。
  const cacheKey = JSON.stringify([path, index["held-on"]]);
  const cached = tournamentAssetCache.get(cacheKey);
  if (cached) {
    return cached;
  }
  const request = fetchJson(path).then((asset) => {
    if (!hasPublicTournamentAsset(asset, index)) {
      throw new Error("公開大会JSONと一覧の内容が一致しません。");
    }
    return asset;
  }).catch((error: unknown) => {
    if (tournamentAssetCache.get(cacheKey) === request) tournamentAssetCache.delete(cacheKey);
    throw error;
  });
  tournamentAssetCache.set(cacheKey, request);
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
export function refreshPublicData(): Promise<PublicDataBundle> {
  if (refreshRequest) return refreshRequest;
  refreshRequest = fetchAndCachePublicData().finally(() => { refreshRequest = undefined; });
  return refreshRequest;
}

function evictPreviousDetails<T>(current: Map<string, T>, previous: Map<string, T>): void {
  for (const [key, entry] of previous) {
    if (current.get(key) === entry) current.delete(key);
  }
}

async function fetchAndCachePublicData(): Promise<PublicDataBundle> {
  const source = statisticsRetryRequest ? statisticsRetryRequest.source : readCacheSource();
  const previousMonthly = new Map(monthlyCache);
  const previousAssets = new Map(tournamentAssetCache);
  const [players, ratingState, parts, tournaments, noticesData, statistics] = await Promise.all([
    loadPublicPlayers(),
    fetchPublicDocument("/data/rating-state.json", "公開レート", isPublishedRatingState),
    fetchPublicDocument("/data/parts.json", "公開パーツ一覧", isPublishedParts),
    fetchJson("/data/tournaments/index.json").then(parsePublicTournamentIndex),
    loadPublicNotices(),
    statisticsRetryRequest?.promise ?? loadPublishedStatistics().catch(() => undefined),
  ]);
  // 更新に失敗したら表示中の公開版を保つため、大会詳細も破棄しない。
  // 更新開始後に始めた新しい詳細取得は引き続き前回比と共有できる。
  evictPreviousDetails(monthlyCache, previousMonthly);
  evictPreviousDetails(tournamentAssetCache, previousAssets);
  // 前回比は補助情報。大会詳細が一時的に取れなくても、確定レートと順位は表示します。
  const changes = await latestRatingChanges(tournaments).catch(() => null);
  const ranking: DerivedRankingEntry[] = Object.entries(ratingState.players)
    .sort(([leftId, left], [rightId, right]) => {
      return right.rating - left.rating || leftId.localeCompare(rightId);
    })
    .map(([playerId, state]) => ({
      "player-id": playerId,
      rating: Math.round(state.rating * 10) / 10,
      "rating-change": !changes ? null : changes.get(playerId) ?? 0,
    }));

  const data: PublicDataBundle = {
    players,
    ranking,
    "rating-state": ratingState,
    parts,
    tournaments,
    notices: noticesData,
    statistics: statistics ?? readPublicDataCache()?.data.statistics ?? emptyStatisticsData(),
    ...(statistics ? {} : { statisticsUnavailable: true }),
  };
  writePublicDataCache({ "cached-at": Date.now(), data }, source);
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

  const request = loadMonthlyTournamentData(index.month);
  const monthlyData = await request;
  const tournament = monthlyData.tournaments[index["tournament-id"]];
  if (!tournament || !hasTournamentDetailContainers(tournament, index["held-on"])) {
    // 一覧と月別JSONの更新がずれた場合、次の操作で該当月だけ再取得する。
    if (monthlyCache.get(index.month) === request) monthlyCache.delete(index.month);
    throw new Error(tournament
      ? "月別データの大会詳細が一覧と一致しません。"
      : "大会詳細が月別データに見つかりませんでした。");
  }
  return tournament;
}
