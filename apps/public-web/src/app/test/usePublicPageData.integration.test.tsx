import { deferred } from "@shared/test/fixtures/deferred";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { emptyStatisticsData, readPublicDataCache } from "../../lib/publicData";
import { makePublicDocumentFixtures, publicDocumentResponse } from "../../lib/test/fixtures/publicDocuments";
import { usePublicPageData } from "../usePublicPageData";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("期限切れの自動取得と手動更新は通信を共有し、失敗時も表示を保って取り直せる", async () => {
  localStorage.clear();
  const delayed = deferred<Response>();
  let delayPlayers = false;
  const documents = makePublicDocumentFixtures("fixture-refresh");
  const fetchMock = vi.fn(async (path: string) => {
    if (delayPlayers && path === "/data/players.json") return delayed.promise;
    return publicDocumentResponse(documents, path);
  });
  vi.stubGlobal("fetch", fetchMock);
  const now = vi.spyOn(Date, "now").mockReturnValue(10_000);
  const first = renderHook(usePublicPageData);
  await waitFor(() => expect(first.result.current.isLoadingData).toBe(false));
  expect(readPublicDataCache()?.["cached-at"]).toBe(10_000);
  first.unmount();

  now.mockReturnValue(10_000 + 60 * 60 * 1_000);
  fetchMock.mockClear();
  documents["/data/players.json"] = { version: 1, "generated-at": "fixture-retry", players: [] };
  delayPlayers = true;
  const { result } = renderHook(usePublicPageData);
  const cached = result.current.publicData;
  expect(cached.players["generated-at"]).toBe("fixture-refresh");
  let manual!: Promise<void>;
  act(() => { manual = result.current.updatePublicData(true); });
  expect(result.current.isRefreshing).toBe(true);
  expect(result.current.publicData).toBe(cached);
  const requests = fetchMock.mock.calls.map(([path]) => path);
  expect(requests).toHaveLength(6);
  expect(new Set(requests).size).toBe(6);

  await act(async () => {
    delayed.resolve(new Response(null, { status: 503 }));
    await manual;
  });
  expect(result.current.isRefreshing).toBe(false);
  expect(result.current.dataError).toContain("503");
  expect(result.current.publicData).toBe(cached);
  expect(readPublicDataCache()?.["cached-at"]).toBe(10_000);

  delayPlayers = false;
  await act(() => result.current.updatePublicData(true));
  expect(result.current.dataError).toBe("");
  expect(result.current.publicData.players["generated-at"]).toBe("fixture-retry");
  expect(readPublicDataCache()?.data.players["generated-at"]).toBe("fixture-retry");
  expect(fetchMock).toHaveBeenCalledTimes(12);
});

it.each([undefined, null])("旧キャッシュの統計が %s なら必須データを保持して統計だけを取り直す", async (oldStatistics) => {
  const statsPath = "/data/statistics.json";
  const documents = makePublicDocumentFixtures("legacy-rankings");
  const fetchMock = vi.fn(async (path: string) => publicDocumentResponse(documents, path));
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(Date, "now").mockReturnValue(40_000);
  const first = renderHook(usePublicPageData);
  await waitFor(() => expect(first.result.current.isLoadingData).toBe(false));
  first.unmount();

  const cache = readPublicDataCache();
  const cacheKey = localStorage.key(0);
  if (!cache || !cacheKey) throw new Error("合成の端末キャッシュを保存できませんでした。");
  localStorage.setItem(cacheKey, JSON.stringify({ ...cache, data: { ...cache.data, statistics: oldStatistics } }));
  const delayedStats = deferred<Response>();
  fetchMock.mockClear();
  fetchMock.mockImplementationOnce(() => delayedStats.promise);
  const { result } = renderHook(usePublicPageData);
  expect(result.current.publicData.players["generated-at"]).toBe("legacy-rankings");
  expect(result.current.publicData.statisticsUnavailable).toBe(true);
  expect(result.current.isRetryingStatistics).toBe(true);
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([statsPath]);

  const newStatistics = { ...emptyStatisticsData(), "generated-at": "recovered-statistics" };
  await act(async () => { delayedStats.resolve(Response.json(newStatistics)); });
  await waitFor(() => expect(result.current.isRetryingStatistics).toBe(false));
  expect(result.current.publicData.statisticsUnavailable).toBeUndefined();
  expect(result.current.publicData.statistics).toEqual(newStatistics);
  expect(readPublicDataCache()?.["cached-at"]).toBe(40_000);
  expect(readPublicDataCache()?.data.statistics).toEqual(newStatistics);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("端末キャッシュの読取拒否中も取得結果を表示し、読取再開後の手動更新で保存を再開する", async () => {
  const documents = makePublicDocumentFixtures("memory-only");
  const fetchMock = vi.fn(async (path: string) => publicDocumentResponse(documents, path));
  vi.stubGlobal("fetch", fetchMock);
  const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("合成の読取拒否", "SecurityError");
  });
  const write = vi.spyOn(Storage.prototype, "setItem");
  const { result } = renderHook(usePublicPageData);
  await waitFor(() => expect(result.current.hasPublicData).toBe(true));
  expect(result.current.publicData.players["generated-at"]).toBe("memory-only");
  expect(result.current.dataError).toBe("");
  expect(fetchMock).toHaveBeenCalledTimes(6);
  expect(read).toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();

  read.mockRestore();
  expect(readPublicDataCache()).toBeNull();
  documents["/data/players.json"] = { version: 1, "generated-at": "saved-again", players: [] };
  await act(() => result.current.updatePublicData(true));
  expect(result.current.publicData.players["generated-at"]).toBe("saved-again");
  expect(readPublicDataCache()?.data.players["generated-at"]).toBe("saved-again");
  expect(fetchMock).toHaveBeenCalledTimes(12);
});

it("新しい全体キャッシュでは一覧の通信なし、期限が切れた一覧の更新は全体の有効期限を延ばさない", async () => {
  const documents = makePublicDocumentFixtures("old");
  const fetchMock = vi.fn(async (path: string) => publicDocumentResponse(documents, path));
  vi.stubGlobal("fetch", fetchMock);
  const now = vi.spyOn(Date, "now").mockReturnValue(10_000);
  const first = renderHook(usePublicPageData);
  await waitFor(() => expect(first.result.current.hasPublicData).toBe(true));
  first.unmount();
  fetchMock.mockClear();
  const warm = renderHook(() => usePublicPageData(true, "news"));
  expect(warm.result.current.hasPageData).toBe(true);
  expect(fetchMock).not.toHaveBeenCalled();
  warm.unmount();

  now.mockReturnValue(10_000 + 60 * 60 * 1_000);
  documents["/data/notices.json"] = { version: 1, "generated-at": "fresh-notices", notices: [] };
  const page = renderHook((news: boolean) => usePublicPageData(true, news ? "news" : "bundle"), { initialProps: true });
  await waitFor(() => expect(page.result.current.publicData.notices["generated-at"]).toBe("fresh-notices"));
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(["/data/notices.json"]);
  expect(readPublicDataCache()?.["cached-at"]).toBe(10_000);
  documents["/data/players.json"] = { version: 1, "generated-at": "fresh-players", players: [] };
  page.rerender(false);
  expect(page.result.current.publicData.notices["generated-at"]).toBe("fresh-notices");
  await waitFor(() => expect(page.result.current.publicData.players["generated-at"]).toBe("fresh-players"));
  expect(fetchMock).toHaveBeenCalledTimes(7);
});
