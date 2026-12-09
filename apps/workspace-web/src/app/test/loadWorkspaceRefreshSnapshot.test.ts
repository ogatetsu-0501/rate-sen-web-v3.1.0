import { describe, expect, it, vi } from "vitest";
import type { InitialPublishedWorkspaceResult, WorkspaceData } from "@workspace/types/workspaceType";
import { loadWorkspaceRefreshSnapshot } from "../loadWorkspaceRefreshSnapshot";

const empty: WorkspaceData = { tournaments: [], players: [], notices: [], "rating-state": null };

function loaders() {
  return {
    loadConfirmedWorkspace: vi.fn(async (): Promise<InitialPublishedWorkspaceResult> => ({ state: "empty" })),
    restorePreviewRatingHistory: vi.fn(async (_data: Pick<WorkspaceData, "cloudflare-preview-revision">) => undefined),
    loadConfirmedPlayers: vi.fn(async (_revision?: number) => []),
    recalculateWorkspaceInWorker: vi.fn(async (data: WorkspaceData) => data),
  };
}

describe("管理画面の読み込み基準", () => {
  it("旧版で端末下書きがあれば初回配信データへ読み替えない", async () => {
    const source = loaders();
    const result = await loadWorkspaceRefreshSnapshot({
      isStaticWorkspace: false, localDraft: empty, legacyPlayers: [], legacyPublishedRatingState: null,
    }, source);
    expect(result.loadedData).toEqual(empty);
    expect(result.resolvedLoadState).toBe("ready");
    expect(source.loadConfirmedWorkspace).not.toHaveBeenCalled();
    expect(source.recalculateWorkspaceInWorker).not.toHaveBeenCalled();
  });

  it("初回データが空と確認できたときだけ空の状態を計算する", async () => {
    const source = loaders();
    const result = await loadWorkspaceRefreshSnapshot({
      isStaticWorkspace: true, localDraft: null, legacyPlayers: [], legacyPublishedRatingState: null,
    }, source);
    expect(result.resolvedLoadState).toBe("empty");
    expect(result.allowInitialParts).toBe(true);
    expect(source.recalculateWorkspaceInWorker).toHaveBeenCalledWith(empty);
    expect(source.loadConfirmedPlayers).not.toHaveBeenCalled();
  });

  it("Cloudflareでは大会と同じ配信版で選手とレート履歴を読み込む", async () => {
    const source = loaders();
    const published = { ...empty, "cloudflare-preview-revision": 7 };
    source.loadConfirmedWorkspace.mockResolvedValue({ state: "ready", data: published });
    let releaseHistory!: (value: undefined) => void;
    source.restorePreviewRatingHistory.mockReturnValue(new Promise(resolve => { releaseHistory = resolve; }));
    const loading = loadWorkspaceRefreshSnapshot({
      isStaticWorkspace: true, localDraft: empty, legacyPlayers: [], legacyPublishedRatingState: null,
    }, source);
    try {
      // 履歴の合成応答が届く前でも、同じ公開版の選手一覧の読取を開始します。
      await vi.waitFor(() => expect(source.loadConfirmedPlayers).toHaveBeenCalledExactlyOnceWith(7));
      expect(source.restorePreviewRatingHistory).toHaveBeenCalledExactlyOnceWith(published);
    } finally {
      releaseHistory(undefined);
    }
    const result = await loading;
    expect(result.loadedData["cloudflare-preview-revision"]).toBe(7);
    expect(result.allowInitialParts).toBe(false);
    expect(source.recalculateWorkspaceInWorker).not.toHaveBeenCalled();
  });
});
