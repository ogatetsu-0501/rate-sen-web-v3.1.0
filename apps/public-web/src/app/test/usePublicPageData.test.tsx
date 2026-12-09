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
