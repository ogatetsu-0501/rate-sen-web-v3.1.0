import { afterEach, describe, expect, it, vi } from "vitest";
import type { RatingStateDocument } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import type { InitialPublishedWorkspaceResult } from "@workspace/lib/publishedWorkspace";
import { loadInitialPublishedWorkspaceData, loadPublishedRatingState } from "@workspace/lib/publishedWorkspace";
import { loadWorkspaceRefreshSnapshot } from "../loadWorkspaceRefreshSnapshot";
import { createConfirmedWorkspaceData } from "./fixtures/confirmedWorkspace";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ratingState: RatingStateDocument = { version: 1, "last-tournament-id": "", "updated-at": "", players: {} };
const empty: WorkspaceData = { tournaments: [], players: [], notices: [], "rating-state": null };

function loaders() {
  return {
    loadLegacyPublishedRatingState: vi.fn(async () => ratingState),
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
      isStaticWorkspace: false, localDraft: empty, legacyPlayers: [],
    }, source);
    expect(result.loadedData).toEqual(empty);
    expect(result.resolvedLoadState).toBe("ready");
    expect(result.currentPublishedRatingState).toBe(ratingState);
    expect(source.loadLegacyPublishedRatingState).toHaveBeenCalledOnce();
    expect(source.loadConfirmedWorkspace).not.toHaveBeenCalled();
    expect(source.recalculateWorkspaceInWorker).not.toHaveBeenCalled();
  });

  it("旧版で端末下書きがなければ公開原本のレートを比較表示にも使い、GETは1回だけ", async () => {
    const source = loaders();
    const loadKeys = vi.fn(async () => { throw Error("空の大会一覧に鍵は不要"); });
    const docs = new Map<string, unknown>([
      ["/data/tournaments/index.json", { version: 1, "generated-at": "", tournaments: [] }],
      ["/data/rating-state.json", ratingState],
    ]);
    vi.stubEnv("VITE_DATA_SITE_BASE_URL", "");
    const fetchMock = vi.fn(async (url: string) => docs.has(url)
      ? Response.json(docs.get(url)) : new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    source.loadConfirmedWorkspace.mockImplementation(() => loadInitialPublishedWorkspaceData(loadKeys));
    source.loadLegacyPublishedRatingState.mockImplementation(loadPublishedRatingState);

    const result = await loadWorkspaceRefreshSnapshot({
      isStaticWorkspace: false, localDraft: null, legacyPlayers: [],
    }, source);

    expect(result.currentPublishedRatingState).toBe(result.loadedData["rating-state"]);
    expect(result.currentPublishedRatingState).toEqual(ratingState);
    expect(fetchMock.mock.calls.filter(([url]) => url === "/data/rating-state.json")).toHaveLength(1);
    expect(source.loadLegacyPublishedRatingState).not.toHaveBeenCalled();
    expect(loadKeys).not.toHaveBeenCalled();
  });

  it("旧版で比較表示用のレート取得だけが失敗しても、端末下書きは使える", async () => {
    const source = loaders();
    source.loadLegacyPublishedRatingState.mockRejectedValue(new Error("合成503"));
    const result = await loadWorkspaceRefreshSnapshot({
      isStaticWorkspace: false, localDraft: empty, legacyPlayers: [],
    }, source);
    expect(result.loadedData).toEqual(empty);
    expect(result.currentPublishedRatingState).toBeNull();
    expect(source.loadConfirmedWorkspace).not.toHaveBeenCalled();
  });

  it("初回データが空と確認できたときだけ空の状態を計算する", async () => {
    const source = loaders();
    const result = await loadWorkspaceRefreshSnapshot({
      isStaticWorkspace: true, localDraft: null, legacyPlayers: [],
    }, source);
    expect(result.resolvedLoadState).toBe("empty");
    expect(result.allowInitialParts).toBe(true);
    expect(source.recalculateWorkspaceInWorker).toHaveBeenCalledWith(empty);
    expect(source.loadConfirmedPlayers).not.toHaveBeenCalled();
  });

  it("Cloudflareでは大会と同じ配信版で選手とレート履歴を読み込む", async () => {
    const source = loaders();
    const published = createConfirmedWorkspaceData(7);
    source.loadConfirmedWorkspace.mockResolvedValue({ state: "ready", data: published });
    let releaseHistory!: (value: undefined) => void;
    source.restorePreviewRatingHistory.mockReturnValue(new Promise(resolve => { releaseHistory = resolve; }));
    const loading = loadWorkspaceRefreshSnapshot({
      isStaticWorkspace: true, localDraft: empty, legacyPlayers: [],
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
    expect(source.loadLegacyPublishedRatingState).not.toHaveBeenCalled();
    expect(source.recalculateWorkspaceInWorker).not.toHaveBeenCalled();
  });
});
