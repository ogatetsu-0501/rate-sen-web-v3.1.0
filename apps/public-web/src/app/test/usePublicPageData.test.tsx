import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as publicDataService from "../../lib/publicData";
import { usePublicPageData } from "../usePublicPageData";

vi.mock("../../lib/publicData", async (importOriginal) => ({
  ...await importOriginal<typeof publicDataService>(),
  readPublicDataCache: vi.fn(),
  isPublicDataCacheFresh: vi.fn(),
  refreshPublicData: vi.fn(),
}));

const cached: publicDataService.PublicDataBundle = {
  players: { version: 1, "generated-at": "cache", players: [] },
  ranking: [],
  "rating-state": { version: 1, "last-tournament-id": "", "updated-at": "", players: {} },
  parts: { version: 1, "updated-at": "", categories: [], parts: [] },
  tournaments: { version: 1, "generated-at": "", tournaments: [] },
  notices: { version: 1, "generated-at": "", notices: [] },
  statistics: publicDataService.emptyStatisticsData(),
};
const fresh = { ...cached, players: { ...cached.players, "generated-at": "fresh" } };
const snapshot = { "cached-at": 111, data: cached };

describe("公開画面の初期データ", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(publicDataService.readPublicDataCache).mockReturnValue(null);
  });

  it("同一スナップショットを初期表示と期限判定に使い、有効なら通信しない", () => {
    vi.mocked(publicDataService.readPublicDataCache).mockReturnValue(snapshot);
    vi.mocked(publicDataService.isPublicDataCacheFresh).mockReturnValue(true);
    const hook = renderHook(() => usePublicPageData());
    hook.rerender();
    expect(hook.result.current.publicData).toBe(cached);
    expect(hook.result.current.isLoadingData).toBe(false);
    expect(publicDataService.readPublicDataCache).toHaveBeenCalledTimes(1);
    expect(publicDataService.isPublicDataCacheFresh).toHaveBeenCalledExactlyOnceWith(snapshot);
    expect(publicDataService.refreshPublicData).not.toHaveBeenCalled();
  });

  it("有効期限切れは表示を保った状態で更新し、成功時だけ差し替える", async () => {
    vi.mocked(publicDataService.readPublicDataCache).mockReturnValue(snapshot);
    vi.mocked(publicDataService.isPublicDataCacheFresh).mockReturnValue(false);
    vi.mocked(publicDataService.refreshPublicData).mockResolvedValue(fresh);
    const { result } = renderHook(() => usePublicPageData());
    expect(result.current.publicData).toBe(cached);
    expect(result.current.isLoadingData).toBe(false);
    await waitFor(() => expect(result.current.publicData).toBe(fresh));
    expect(publicDataService.readPublicDataCache).toHaveBeenCalledTimes(1);
    expect(publicDataService.refreshPublicData).toHaveBeenCalledTimes(1);
  });

  it("保存がないときの読込失敗後に手動で取り直せる", async () => {
    vi.mocked(publicDataService.refreshPublicData)
      .mockRejectedValueOnce(new Error("合成通信エラー"))
      .mockResolvedValueOnce(fresh);
    const { result } = renderHook(() => usePublicPageData());
    expect(result.current.isLoadingData).toBe(true);
    await waitFor(() => expect(result.current.dataError).toBe("合成通信エラー"));
    expect(result.current.isLoadingData).toBe(false);
    await act(() => result.current.updatePublicData(true));
    expect(result.current.publicData).toBe(fresh);
    expect(result.current.dataError).toBe("");
    expect(result.current.isRefreshing).toBe(false);
    expect(publicDataService.refreshPublicData).toHaveBeenCalledTimes(2);
  });
});
