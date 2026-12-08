import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { readPublicDataCache } from "../../lib/publicData";
import { usePublicPageData } from "../usePublicPageData";

const baseDocuments: Record<string, object> = {
  "/data/players.json": { version: 1, "generated-at": "fixture-refresh", players: [] },
  "/data/rating-state.json": { version: 1, "last-tournament-id": "", "updated-at": "", players: {} },
  "/data/parts.json": { version: 1, "updated-at": "", categories: [], parts: [] },
  "/data/tournaments/index.json": { version: 1, "generated-at": "", tournaments: [] },
  "/data/notices.json": { version: 1, "generated-at": "", notices: [] },
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("期限切れの自動取得と手動更新は通信を共有し、失敗時も表示を保って取り直せる", async () => {
  localStorage.clear();
  let respond!: (response: Response) => void;
  const delayed = new Promise<Response>((resolve) => { respond = resolve; });
  let delayPlayers = false;
  const documents = { ...baseDocuments };
  const fetchMock = vi.fn(async (path: string) => {
    if (delayPlayers && path === "/data/players.json") return delayed;
    const body = documents[path];
    return body ? Response.json(body) : new Response(null, { status: 404 });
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
    respond(new Response(null, { status: 503 }));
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
