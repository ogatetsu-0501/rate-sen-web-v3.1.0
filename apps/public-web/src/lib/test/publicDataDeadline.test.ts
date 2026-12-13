import { afterEach, expect, it, vi } from "vitest";
import { emptyStatisticsData, readPublicDataCache, refreshPublicData, retryPublicStatistics } from "@public/lib/publicData";
import { makePublicDocumentFixtures } from "./fixtures/publicDocuments";

const playersPath = "/data/players.json";
const statisticsPath = "/data/statistics.json";
const oldStatistics = { ...emptyStatisticsData(), "generated-at": "2026-01-01T00:00:00Z" };
const newStatistics = { ...oldStatistics, "generated-at": "2026-01-02T00:00:00Z" };

function waitForAbort<T>(signal: AbortSignal | null | undefined): Promise<T> {
  if (!signal) throw new Error("The fixture request must receive an abort signal.");
  return new Promise((_, reject) => {
    const onAbort = () => reject(new DOMException("Stopped", "AbortError"));
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("必須JSONの無応答を打ち切り、端末キャッシュを残して手動で読み直せる", async () => {
  vi.useFakeTimers();
  const documents = makePublicDocumentFixtures();
  let stall = false;
  const fetchMock = vi.fn((url: string, options: RequestInit) => url === playersPath && stall
    ? waitForAbort<Response>(options.signal)
    : Promise.resolve(Response.json(documents[url] ?? oldStatistics)));
  vi.stubGlobal("fetch", fetchMock);
  await refreshPublicData();
  const saved = readPublicDataCache();
  expect(saved).not.toBeNull();

  stall = true;
  fetchMock.mockClear();
  const loading = refreshPublicData();
  const rejected = expect(loading).rejects.toThrow("タイムアウト");
  expect(refreshPublicData()).toBe(loading);
  await vi.advanceTimersByTimeAsync(29_999);
  const signal = fetchMock.mock.calls.find(([url]) => url === playersPath)?.[1].signal;
  expect(signal?.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await rejected;
  expect(signal?.aborted).toBe(true);
  expect(fetchMock).toHaveBeenCalledTimes(6);
  expect(readPublicDataCache()).toEqual(saved);

  stall = false;
  await expect(refreshPublicData()).resolves.toMatchObject({ players: documents[playersPath] });
  expect(fetchMock).toHaveBeenCalledTimes(12);
  const recoveredSignals = fetchMock.mock.calls.slice(6).map(([, options]) => options.signal);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(recoveredSignals.map(signal => signal?.aborted)).toEqual(Array(6).fill(false));
});

it("統計は応答ヘッダー後でも期限を適用し、古い統計を保持して統計だけ再試行できる", async () => {
  vi.useFakeTimers();
  const documents = makePublicDocumentFixtures();
  let stage: "old" | "stalled-body" | "new" = "old";
  const fetchMock = vi.fn(async (url: string, options: RequestInit) => {
    if (url !== statisticsPath) return Response.json(documents[url]);
    if (stage !== "stalled-body") return Response.json(stage === "old" ? oldStatistics : newStatistics);
    // 模擬ヘッダー到着後も本文は同じsignalで待ち続ける。
    return { ok: true, status: 200, json: () => waitForAbort(options.signal) };
  });
  vi.stubGlobal("fetch", fetchMock);
  await refreshPublicData();

  stage = "stalled-body";
  fetchMock.mockClear();
  const refreshing = refreshPublicData();
  await vi.advanceTimersByTimeAsync(30_000);
  await expect(refreshing).resolves.toMatchObject({ statistics: oldStatistics, statisticsUnavailable: true });
  expect(fetchMock).toHaveBeenCalledTimes(6);
  expect(readPublicDataCache()?.data.statistics).toEqual(oldStatistics);

  stage = "new";
  fetchMock.mockClear();
  await expect(retryPublicStatistics()).resolves.toEqual(newStatistics);
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([statisticsPath]);
  expect(readPublicDataCache()?.data.statistics).toEqual(newStatistics);
  const recoveredSignal = fetchMock.mock.calls[0]?.[1].signal;
  await vi.advanceTimersByTimeAsync(30_000);
  expect(recoveredSignal?.aborted).toBe(false);
});
