import { afterEach, expect, it, vi } from "vitest";
import { loadInitialPublishedWorkspaceData, loadPublishedRatingState } from "../publishedWorkspace";

const ratings = { version: 1, "last-tournament-id": "fixture", "updated-at": "2026-11-11", players: {} };

function pendingUntilAbort(signal: AbortSignal | null | undefined) {
  if (!signal) throw new Error("合成の読取にAbortSignalがありません。");
  return new Promise<never>((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("レートJSONのヘッダーが止まっても30秒で終了し、次の手動読取だけ再開できる", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockImplementationOnce((_path, options) => pendingUntilAbort(options?.signal))
    .mockResolvedValueOnce(Response.json(ratings));
  vi.stubGlobal("fetch", fetch);

  const outcome = expect(loadPublishedRatingState()).rejects.toThrow("公開済みデータの読み込みがタイムアウト");
  await vi.advanceTimersByTimeAsync(30_000);
  await outcome;
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  await expect(loadPublishedRatingState()).resolves.toEqual(ratings);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("一覧のJSON本文が止まった場合は初回利用扱いにせず、次の全404だけ初回扱いにする", async () => {
  vi.useFakeTimers();
  let shouldDelay = true;
  const fetch = vi.fn<typeof globalThis.fetch>(async (path, options) => {
    if (shouldDelay && String(path).endsWith("/data/tournaments/index.json")) {
      const response = Response.json({ version: 1, tournaments: [] });
      response.json = () => pendingUntilAbort(options?.signal);
      return response;
    }
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);
  const keys = vi.fn(async () => { throw new Error("合成の復元では鍵を読まない。"); });

  const outcome = expect(loadInitialPublishedWorkspaceData(keys)).rejects.toThrow("公開済みデータの読み込みがタイムアウト");
  await vi.advanceTimersByTimeAsync(30_000);
  await outcome;
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);

  shouldDelay = false;
  await expect(loadInitialPublishedWorkspaceData(keys)).resolves.toEqual({ state: "empty" });
  expect(fetch).toHaveBeenCalledTimes(6);
  expect(keys).not.toHaveBeenCalled();
});
