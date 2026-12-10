import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PartsData, WorkspaceAccess } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import { useWorkspaceController } from "../useWorkspaceController";

const service = vi.hoisted(() => ({
  readSnapshot: vi.fn(),
  restoreDraft: vi.fn(),
  loadActiveDraft: vi.fn(),
  replaceParts: vi.fn(),
  readParts: vi.fn(),
}));

vi.mock("@workspace/lib/workspaceConnection", () => ({
  readWorkspaceConnection: () => ({ mode: "static-active", apiBaseUrl: "https://fixture.invalid" }),
}));
vi.mock("@workspace/lib/workspaceStore", () => ({ loadWorkspaceDraft: async () => null }));
vi.mock("@workspace/features/workspace-drafts/firestoreDrafts", () => ({
  loadActiveWorkspaceDraft: service.loadActiveDraft,
}));
vi.mock("@workspace/features/workspace-drafts/recoverWorkspaceDraftOnLoad", () => ({
  recoverWorkspaceDraftOnLoad: async ({ initialServerDraft }: { initialServerDraft: unknown }) => initialServerDraft,
}));
vi.mock("../workspacePublicationReads", () => ({
  createWorkspacePublicationReads: () => ({ assertConfirmedRevision: async () => {} }),
}));
vi.mock("../loadWorkspaceRefreshSnapshot", () => ({ loadWorkspaceRefreshSnapshot: service.readSnapshot }));
vi.mock("@workspace/features/workspace-drafts/applyWorkspaceDraftOnLoad", () => ({
  applyWorkspaceDraftOnLoad: service.restoreDraft,
}));
vi.mock("@workspace/features/workspace-drafts/useWorkspaceDraftAutosave", () => ({ useWorkspaceDraftAutosave: () => {} }));
vi.mock("@workspace/features/rating/useWorkspaceRatingFallback", () => ({ useWorkspaceRatingFallback: () => [] }));
vi.mock("@workspace/features/parts/partsStore", () => ({
  loadPublishedPartsData: service.readParts,
  replacePartsDraftFromPublished: service.replaceParts,
  isPartsDraftDirty: () => false,
}));

const access: WorkspaceAccess = { uid: "fixture-manager", role: "super-admin" };

function data(revision: number): WorkspaceData {
  return { players: [], tournaments: [], notices: [], "rating-state": null, "cloudflare-preview-revision": revision };
}

function snapshot(revision: number) {
  return { loadedData: data(revision), committed: [], currentPublishedRatingState: null, resolvedLoadState: "ready", allowInitialParts: false };
}

function parts(revision: string): PartsData {
  return { version: 1, "updated-at": revision, categories: [], parts: [] };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

describe("管理画面の再読み込み", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    service.readParts.mockResolvedValue(parts("fixture-default"));
  });

  it.each(["success", "failure"] as const)("古い下書き復元が後から終了しても新しい画面を維持する (%s)", async (oldResult) => {
    const first = deferred<{ data: WorkspaceData; parts: PartsData; navigation: { page: "matches"; id: string; token: string } }>();
    service.loadActiveDraft.mockResolvedValueOnce({ "draft-kind": "tournament-drafts", document: { "base-revision": 1 } })
      .mockResolvedValueOnce(undefined);
    service.readSnapshot.mockResolvedValueOnce(snapshot(1)).mockResolvedValueOnce(snapshot(2));
    service.restoreDraft.mockReturnValueOnce(first.promise);

    const { result } = renderHook(() => useWorkspaceController(access));
    await waitFor(() => expect(service.restoreDraft).toHaveBeenCalledTimes(1));

    await act(async () => { await result.current.refreshData(); });
    expect(result.current.data["cloudflare-preview-revision"]).toBe(2);
    const currentPage = result.current.currentPage;

    await act(async () => {
      if (oldResult === "success") first.resolve({
        data: data(1), parts: { version: 1, "updated-at": "", categories: [], parts: [] },
        navigation: { page: "matches", id: "fixture-old", token: "old-fixture-token" },
      });
      else first.reject(new Error("古い読み込みエラー"));
    });

    expect(result.current.data["cloudflare-preview-revision"]).toBe(2);
    expect(result.current.currentPage).toBe(currentPage);
    expect(result.current.selectedTournamentId).toBe("");
    expect(result.current.error).toBe("");
    expect(result.current.isLoading).toBe(false);
    expect(service.replaceParts).toHaveBeenCalledTimes(1);
  });
  it("最新の復元に失敗したときはエラーと失敗状態を表示する", async () => {
    service.loadActiveDraft.mockResolvedValueOnce({ "draft-kind": "tournament-drafts", document: { "base-revision": 1 } });
    service.readSnapshot.mockResolvedValueOnce(snapshot(1));
    service.restoreDraft.mockRejectedValueOnce(new Error("最新の復元エラー"));
    const { result } = renderHook(() => useWorkspaceController(access));
    await waitFor(() => expect(result.current.loadState).toBe("failed"));
    expect(result.current.error).toBe("最新の復元エラー");
    expect(result.current.data["cloudflare-preview-revision"]).toBeUndefined();
    expect(service.replaceParts).not.toHaveBeenCalled();
  });

  it("確定パーツだけの取得失敗では現在版を保持し、再試行の成功だけを端末へ反映する", async () => {
    service.readSnapshot.mockResolvedValueOnce(snapshot(1)).mockResolvedValueOnce(snapshot(2)).mockResolvedValueOnce(snapshot(3));
    const approved = parts("fixture-1");
    const recovered = parts("fixture-3");
    service.readParts.mockResolvedValueOnce(approved)
      .mockRejectedValueOnce(new Error("パーツ取得の合成エラー"))
      .mockResolvedValueOnce(recovered);

    const { result } = renderHook(() => useWorkspaceController(access));
    await waitFor(() => expect(result.current.loadState).toBe("ready"));
    expect(result.current.data["cloudflare-preview-revision"]).toBe(1);
    expect(result.current.partsData).toBe(approved);

    await act(async () => { await result.current.refreshData(); });
    expect(result.current.loadState).toBe("failed");
    expect(result.current.error).toBe("パーツ取得の合成エラー");
    expect(result.current.data["cloudflare-preview-revision"]).toBe(1);
    expect(result.current.partsData).toBe(approved);
    expect(service.replaceParts.mock.calls).toEqual([[approved]]);

    await act(async () => { await result.current.refreshData(); });
    expect(result.current.loadState).toBe("ready");
    expect(result.current.error).toBe("");
    expect(result.current.data["cloudflare-preview-revision"]).toBe(3);
    expect(result.current.partsData).toBe(recovered);
    expect(service.replaceParts.mock.calls).toEqual([[approved], [recovered]]);
  });

  it.each(["success", "failure"] as const)("古いパーツ取得の完了は新しい表示や端末保存に影響しない (%s)", async (oldOutcome) => {
    const old = deferred<PartsData>();
    const newest = parts("fixture-new");
    service.readSnapshot.mockResolvedValueOnce(snapshot(1)).mockResolvedValueOnce(snapshot(2));
    service.readParts.mockReturnValueOnce(old.promise).mockResolvedValueOnce(newest);

    const { result } = renderHook(() => useWorkspaceController(access));
    await waitFor(() => expect(service.readParts).toHaveBeenCalledTimes(1));
    expect(result.current.isLoading).toBe(true);
    expect(service.replaceParts).not.toHaveBeenCalled();

    await act(async () => { await result.current.refreshData(); });
    await act(async () => {
      if (oldOutcome === "success") old.resolve(parts("fixture-old"));
      else old.reject(new Error("古いパーツ取得の合成エラー"));
    });
    expect(result.current.loadState).toBe("ready");
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBe("");
    expect(result.current.data["cloudflare-preview-revision"]).toBe(2);
    expect(result.current.partsData).toBe(newest);
    expect(service.replaceParts.mock.calls).toEqual([[newest]]);
  });
});
