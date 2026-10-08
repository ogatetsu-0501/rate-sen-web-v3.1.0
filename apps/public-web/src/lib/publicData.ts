import type {
  MonthlyTournamentData,
  MonthlyTournamentEntry,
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


export function readPublicDataCache(): PublicDataCache | null {
  try {
    const serialized = localStorage.getItem(CACHE_KEY);
    if (!serialized) {
      return null;
    }
    const parsed = JSON.parse(serialized) as Partial<PublicDataCache>;
    if (typeof parsed["cached-at"] !== "number" || !parsed.data) {
      return null;
    }
    const data = parsed.data as PublicDataBundle;
    data.statistics ??= emptyStatisticsData();
    return { "cached-at": parsed["cached-at"], data };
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
  const request = fetchJson<MonthlyTournamentData>(
    `/data/tournaments/${encodeURIComponent(month)}.json`,
  ).catch((error: unknown) => {
    monthlyCache.delete(month);
    throw error;
  });
  monthlyCache.set(month, request);
  return request;
}

async function latestRatingChanges(
  tournaments: PublicTournamentIndexData,
): Promise<Map<string, number>> {
  const latest = tournaments.tournaments.at(0);
  if (!latest) {
    return new Map();
  }
  const monthlyData = await loadMonthlyTournamentData(latest.month);
  const tournament = monthlyData.tournaments[latest["tournament-id"]];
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
  const [players, ratingState, parts, tournaments, noticesData, statistics] = await Promise.all([
    fetchJson<PublicPlayersData>("/data/players.json"),
    fetchJson<RatingStateDocument>("/data/rating-state.json"),
    fetchJson<PartsData>("/data/parts.json"),
    fetchJson<PublicTournamentIndexData>("/data/tournaments/index.json"),
    fetchJson<NoticesData>("/data/notices.json"),
    fetchJson<PublicStatisticsData>("/data/statistics.json").catch(() => emptyStatisticsData()),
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

/** 大会履歴では対象大会の月ファイルだけ読み、公開部分を返します。 */
export async function loadTournamentDetail(
  month: string,
  tournamentId: string,
): Promise<MonthlyTournamentEntry> {
  const monthlyData = await loadMonthlyTournamentData(month);
  const tournament = monthlyData.tournaments[tournamentId];
  if (!tournament) {
    throw new Error("大会詳細が月別データに見つかりませんでした。");
  }
  return tournament;
}
