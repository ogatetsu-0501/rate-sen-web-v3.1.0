import { act, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyStatisticsData, readPublicDataCache, type PublicDataBundle } from "../../lib/publicData";
import { usePublicPageData } from "../usePublicPageData";

const cacheKey = "rate-sen-static-public-data-v6";
const statisticsPath = "/data/statistics.json";
const newest = { ...emptyStatisticsData(), "generated-at": "2026-12-09T10:00:00Z" };
const cached: PublicDataBundle = {
  players: { version: 1, "generated-at": "", players: [] },
  "rating-state": { version: 1, "last-tournament-id": "", "updated-at": "", players: {} },
  ranking: [],
  parts: { version: 1, "updated-at": "", categories: [], parts: [] },
  tournaments: { version: 1, "generated-at": "", tournaments: [] },
  notices: { version: 1, "generated-at": "", notices: [] },
  statistics: { ...emptyStatisticsData(), "generated-at": "2026-12-08T10:00:00Z" },
  statisticsUnavailable: true,
};
const documents = new Map<string, unknown>([
  ["/data/players.json", cached.players],
  ["/data/rating-state.json", cached["rating-state"]],
  ["/data/parts.json", cached.parts],
  ["/data/tournaments/index.json", cached.tournaments],
  ["/data/notices.json", cached.notices],
  [statisticsPath, newest],
]);

function pendingResponse() {
  let resolve: (value: Response) => void = () => { throw new Error("Response not initialized"); };
  const promise = new Promise<Response>((finish) => { resolve = finish; });
  return { promise, resolve };
}

function save(cachedAt: number, data = cached): void {
  localStorage.setItem(cacheKey, JSON.stringify({ "cached-at": cachedAt, data }));
}

describe("公開画面の起動時読み込み", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubEnv("VITE_DATA_SITE_BASE_URL", "");
    vi.stubEnv("VITE_PUBLIC_DATA_CACHE_TTL_MS", "600000");
  });
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each(["success", "failure"] as const)("統計の再試行中に全体更新が始まっても取得済み統計を保持する (%s)", async outcome => {
    const timestamp = Date.now() - 1_000;
    save(timestamp, { ...cached, statisticsUnavailable: undefined });
    const playersPath = "/data/players.json";
    const statistics = pendingResponse();
    const players = pendingResponse();
    const fetchMock = vi.fn((url: string) => {
      if (url === statisticsPath) return statistics.promise;
      if (url === playersPath) return players.promise;
      return Promise.resolve(Response.json(documents.get(url)));
    });
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(usePublicPageData, { wrapper: StrictMode });
    const refreshedPlayers = { ...result.current.publicData.players, "generated-at": "2026-12-09T00:00:00Z" };

    let statisticsAttempt: Promise<void> | undefined;
    let refreshAttempt: Promise<void> | undefined;
    act(() => {
      statisticsAttempt = result.current.updateStatistics();
      refreshAttempt = result.current.updatePublicData(true);
    });
    await act(async () => { statistics.resolve(Response.json(newest)); await statisticsAttempt; });
    expect(result.current.publicData.statistics).toEqual(newest);
    expect(result.current.isRefreshing).toBe(true);
    expect(readPublicDataCache()?.data.statistics).toEqual(cached.statistics);

    await act(async () => {
      players.resolve(outcome === "success" ? Response.json(refreshedPlayers) : new Response(null, { status: 503 }));
      await refreshAttempt;
    });
    expect(fetchMock.mock.calls.map(([url]) => url).sort()).toEqual([...documents.keys()].sort());
    expect(result.current.publicData.statistics).toEqual(newest);
    expect(result.current.isRefreshing).toBe(false);
    const stored = readPublicDataCache();
    expect(stored?.data.statistics).toEqual(newest);
    if (outcome === "success") {
      expect(stored?.["cached-at"]).toBeGreaterThan(timestamp);
      expect(stored?.data.players).toEqual(refreshedPlayers);
      expect(result.current.dataError).toBe("");
    } else {
      expect(stored?.["cached-at"]).toBe(timestamp);
      expect(stored?.data.players).toEqual(cached.players);
      expect(result.current.dataError).toContain("503");
    }
  });

  it("全体取得が空の理由で失敗しても、初回待機と失敗と手動再試行を区別する", async () => {
    const failed = pendingResponse();
    const recovery = pendingResponse();
    let attempt = 0;
    const fetchMock = vi.fn((url: string) => {
      if (url !== "/data/players.json") return Promise.resolve(Response.json(documents.get(url)));
      attempt += 1;
      return attempt === 1 ? failed.promise.then(() => { throw new Error("　"); }) : recovery.promise;
    });
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => usePublicPageData());
    expect(result.current.hasPublicData).toBe(false);
    expect(result.current.isLoadingData).toBe(true);
    expect(result.current.isRefreshing).toBe(false);
    await act(async () => failed.resolve(Response.json(cached.players)));
    expect(result.current.dataError).toBe("公開データを取得できませんでした。");
    expect(result.current.isLoadingData).toBe(false);
    expect(result.current.hasPublicData).toBe(false);

    let retry!: Promise<void>;
    act(() => { retry = result.current.updatePublicData(true); });
    expect(result.current.isLoadingData).toBe(true);
    expect(result.current.isRefreshing).toBe(true);
    expect(result.current.dataError).toBe("");
    await act(async () => { recovery.resolve(Response.json(cached.players)); await retry; });
    expect(result.current.hasPublicData).toBe(true);
    expect(result.current.isLoadingData).toBe(false);
    expect(result.current.isRefreshing).toBe(false);
    expect(result.current.dataError).toBe("");
    expect(attempt).toBe(2);
  });

  it("新しい必須キャッシュがあれば統計だけを取得し、時刻は延長しない", async () => {
    const timestamp = Date.now() - 1_000;
    save(timestamp);
    const fetchMock = vi.fn(async (url: string) => Response.json(documents.get(url)));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(usePublicPageData, { wrapper: StrictMode });

    await waitFor(() => expect(result.current.publicData.statistics).toEqual(newest));
    expect(result.current.publicData.statisticsUnavailable).toBeUndefined();
    expect(result.current.isLoadingData).toBe(false);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([statisticsPath]);
    expect(readPublicDataCache()?.["cached-at"]).toBe(timestamp);
  });

  it("起動時の統計失敗で既存表示を消さず、自動で繰り返さずに手動再試行できる", async () => {
    save(Date.now() - 1_000);
    const fetchMock = vi.fn(async (_url: string) => Response.json(newest))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(usePublicPageData, { wrapper: StrictMode });

    await waitFor(() => expect(result.current.isRetryingStatistics).toBe(false));
    expect(result.current.publicData.statistics).toEqual(cached.statistics);
    expect(result.current.publicData.statisticsUnavailable).toBe(true);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([statisticsPath]);

    await act(async () => { await result.current.updateStatistics(); });
    expect(result.current.publicData.statistics).toEqual(newest);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([statisticsPath, statisticsPath]);
  });

  it.each(["expired", "empty"])("%sでは起動時に従来どおり全体を読み込む", async kind => {
    if (kind === "expired") save(Date.now() - 900_000);
    const fetchMock = vi.fn(async (url: string) => Response.json(documents.get(url)));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(usePublicPageData, { wrapper: StrictMode });

    await waitFor(() => expect(result.current.publicData.statistics).toEqual(newest));
    expect(fetchMock.mock.calls.map(([url]) => url).sort()).toEqual([...documents.keys()].sort());
  });

  it("必須データの取得に失敗したら古い表示と保存内容を維持し、手動更新で復旧する", async () => {
    const timestamp = Date.now() - 900_000;
    save(timestamp);
    const storedBefore = localStorage.getItem(cacheKey);
    const requiredPath = "/data/players.json";
    let fail = true;
    const fetchMock = vi.fn(async (url: string) => {
      if (fail && url === requiredPath) return new Response(null, { status: 503 });
      return Response.json(documents.get(url));
    });
    vi.stubGlobal("fetch", fetchMock);
    const { result, rerender } = renderHook(usePublicPageData, { wrapper: StrictMode });

    await waitFor(() => expect(result.current.dataError).toContain("503"));
    expect(result.current.hasPublicData).toBe(true);
    expect(result.current.isLoadingData).toBe(false);
    expect(result.current.publicData.statistics).toEqual(cached.statistics);
    expect(localStorage.getItem(cacheKey)).toBe(storedBefore);
    rerender();
    expect(fetchMock.mock.calls.map(([url]) => url).sort()).toEqual([...documents.keys()].sort());

    fail = false;
    await act(async () => { await result.current.updatePublicData(true); });
    expect(result.current.dataError).toBe("");
    expect(result.current.isRefreshing).toBe(false);
    expect(result.current.publicData.statistics).toEqual(newest);
    expect(readPublicDataCache()?.data.statistics).toEqual(newest);
    expect(readPublicDataCache()?.["cached-at"]).toBeGreaterThan(timestamp);
    const paths = fetchMock.mock.calls.map(([url]) => url);
    expect(paths.slice(documents.size).sort()).toEqual([...documents.keys()].sort());
  });

  it("新しい正常キャッシュは通信なしで開き、手動全体更新は維持する", async () => {
    save(Date.now() - 1_000, { ...cached, statisticsUnavailable: undefined });
    const fetchMock = vi.fn(async (url: string) => Response.json(documents.get(url)));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(usePublicPageData, { wrapper: StrictMode });
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => { await result.current.updatePublicData(true); });
    expect(fetchMock.mock.calls.map(([url]) => url).sort()).toEqual([...documents.keys()].sort());
    expect(result.current.publicData.statistics).toEqual(newest);
  });
});

it.each(["fresh", "statistics", "expires-while-waiting"] as const)(
  "必要な画面を開いた時点のキャッシュで取得を選ぶ (%s)",
  async (scenario) => {
    const timestamp = 1_000;
    const ttl = 600_000;
    const clock = vi.spyOn(Date, "now").mockReturnValue(timestamp + 1);
    vi.stubEnv("VITE_DATA_SITE_BASE_URL", "");
    vi.stubEnv("VITE_PUBLIC_DATA_CACHE_TTL_MS", String(ttl));
    save(timestamp, scenario === "statistics" ? cached : { ...cached, statisticsUnavailable: undefined });
    const fetcher = vi.fn(async (path: string) => Response.json(documents.get(path)));
    vi.stubGlobal("fetch", fetcher);
    const page = renderHook(shouldLoad => usePublicPageData(shouldLoad), {
      initialProps: false,
      wrapper: StrictMode,
    });
    try {
      expect(fetcher).not.toHaveBeenCalled();
      if (scenario === "expires-while-waiting") clock.mockReturnValue(timestamp + ttl);
      await act(async () => { page.rerender(true); });

      const expected = scenario === "fresh" ? []
        : scenario === "statistics" ? [statisticsPath] : [...documents.keys()].sort();
      expect(fetcher.mock.calls.map(([path]) => path).sort()).toEqual(expected);
      expect(page.result.current.publicData.statistics).toEqual(scenario === "fresh" ? cached.statistics : newest);
      expect(readPublicDataCache()?.["cached-at"]).toBe(scenario === "expires-while-waiting" ? timestamp + ttl : timestamp);
    } finally {
      page.unmount();
      localStorage.clear();
      clock.mockRestore();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  },
);
