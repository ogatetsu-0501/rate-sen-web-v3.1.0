import { deferred } from "@shared/test/fixtures/deferred";
import { workspaceEmptyParts } from "@workspace/test/fixtures/workspaceParts";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PartsData, PublicStatisticsData, WorkspaceAccess } from "@shared/types";
import type { ActiveWorkspaceDraft } from "@workspace/features/workspace-drafts/types";
import type { TournamentDraftDocument } from "@workspace/features/tournament-drafts/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import { loadStatisticsDraft, saveStatisticsDraft } from "@workspace/features/statistics/statisticsStore";
import { tournamentPlayer } from "@workspace/features/tournaments/test/fixtures/tournamentPlayer";
import { draftTargetKey, playerDraftBaseKey } from "@workspace/features/workspace-drafts/draftModel";
import { useWorkspaceController } from "../useWorkspaceController";
import App from "../../App";
import type { User } from "firebase/auth";
import { ensurePrivateDataKeyDocument, loadWorkspaceAccess, observeWorkspaceUser, signInWorkspace, signOutWorkspace } from "@workspace/lib/firebase";

const service = vi.hoisted(() => ({
  readSnapshot: vi.fn(),
  confirmRevision: vi.fn(),
  restoreDraft: vi.fn(),
  loadActiveDraft: vi.fn(),
  replaceParts: vi.fn(),
  readParts: vi.fn(),
  writeDraft: vi.fn(),
  saveMasterDraft: vi.fn(),
  readConfirmed: vi.fn(),
  generateStatistics: vi.fn(),
  recalculate: vi.fn(),
  writeLocalParts: vi.fn(),
  readPublicationSession: vi.fn(),
}));

vi.mock("@workspace/lib/firebase", () => ({
  ensurePrivateDataKeyDocument: vi.fn(),
  observeWorkspaceUser: vi.fn(),
  loadWorkspaceAccess: vi.fn(),
  signInWorkspace: vi.fn(),
  signOutWorkspace: vi.fn(),
}));
vi.mock("@workspace/lib/workspaceStore", () => ({ loadWorkspaceDraft: async () => null }));
vi.mock("@workspace/features/workspace-drafts/firestoreDrafts", () => ({
  loadActiveWorkspaceDraft: service.loadActiveDraft,
  writeWorkspaceDraft: service.writeDraft,
  saveMasterDraft: service.saveMasterDraft,
}));
vi.mock("@workspace/features/workspace-drafts/recoverWorkspaceDraftOnLoad", () => ({
  recoverWorkspaceDraftOnLoad: async ({ initialServerDraft }: { initialServerDraft: unknown }) => initialServerDraft,
}));
vi.mock("../workspacePublicationReads", () => ({
  createWorkspacePublicationReads: () => ({
    assertConfirmedRevision: service.confirmRevision,
    loadConfirmedWorkspace: service.readConfirmed,
    restorePreviewRatingHistory: async () => undefined,
    loadConfirmedPlayers: async () => [],
  }),
}));
vi.mock("../loadWorkspaceRefreshSnapshot", () => ({ loadWorkspaceRefreshSnapshot: service.readSnapshot }));
vi.mock("@workspace/features/workspace-drafts/applyWorkspaceDraftOnLoad", () => ({
  applyWorkspaceDraftOnLoad: service.restoreDraft,
}));
vi.mock("@workspace/features/workspace-drafts/useWorkspaceDraftAutosave", () => ({ useWorkspaceDraftAutosave: () => {} }));
vi.mock("@workspace/lib/workspaceWorkerClient", () => ({
  recalculateWorkspaceInWorker: service.recalculate,
  generateStatisticsInWorker: service.generateStatistics,
}));
vi.mock("@workspace/features/rating/useWorkspaceRatingFallback", () => ({ useWorkspaceRatingFallback: () => [] }));
vi.mock("@workspace/features/publish/workspacePublicationSession", () => ({
  readWorkspacePublicationSession: service.readPublicationSession,
}));
vi.mock("@workspace/features/parts/partsStore", () => ({
  loadPublishedPartsData: service.readParts,
  replacePartsDraftFromPublished: service.replaceParts,
  savePartsDraft: service.writeLocalParts,
  isPartsDraftDirty: () => false,
}));

const connection = { mode: "static-active", apiBaseUrl: "https://fixture.invalid" } as const;
const access: WorkspaceAccess = { uid: "fixture-manager", role: "super-admin" };

function data(revision: number): WorkspaceData {
  return { players: [], tournaments: [], notices: [], "rating-state": null, "cloudflare-preview-revision": revision };
}

function snapshot(revision: number) {
  return { loadedData: data(revision), committed: [], currentPublishedRatingState: null, resolvedLoadState: "ready", allowInitialParts: false };
}


beforeEach(() => {
  vi.resetAllMocks();
  service.recalculate.mockImplementation(async (draft: WorkspaceData) => draft);
  service.readParts.mockResolvedValue(workspaceEmptyParts("fixture-default"));
  service.confirmRevision.mockResolvedValue(undefined);
});

describe("管理画面の再読み込み", () => {
  it("通常タブの往復では全体を再取得せず、明示再読込で各サービスを1回ずつ呼ぶ", async () => {
    service.loadActiveDraft.mockResolvedValue(undefined);
    service.readSnapshot.mockResolvedValueOnce(snapshot(1)).mockResolvedValueOnce(snapshot(2));
    const { result } = renderHook(() => useWorkspaceController(access, connection));

    // コントローラーから各サービスへの呼び出し回数であり、実際のHTTP通信数ではない。
    function expectReads(count: number) {
      expect(service.loadActiveDraft).toHaveBeenCalledTimes(count);
      expect(service.readSnapshot).toHaveBeenCalledTimes(count);
      expect(service.readParts).toHaveBeenCalledTimes(count);
      expect(service.confirmRevision).toHaveBeenCalledTimes(count);
    }

    await waitFor(() => expect(result.current.loadState).toBe("ready"));
    expect(result.current.currentPage).toBe("export");
    expectReads(1);
    for (const page of ["players", "parts", "tournaments", "notices", "tournaments", "parts", "players", "export"] as const) {
      await act(async () => { result.current.setCurrentPage(page); });
      expect(result.current.currentPage).toBe(page);
      expect(result.current.loadState).toBe("ready");
      expectReads(1);
    }

    await act(async () => { await result.current.refreshData(); });
    expect(result.current.loadState).toBe("ready");
    expect(result.current.data["cloudflare-preview-revision"]).toBe(2);
    expectReads(2);
    expect(service.confirmRevision.mock.calls).toEqual([[1], [2]]);
  });

  it.each(["success", "failure"] as const)("初回の下書き取得が遅れても新しい再読込の結果を維持する (%s)", async (oldOutcome) => {
    const first = deferred<ActiveWorkspaceDraft | undefined>();
    service.loadActiveDraft.mockReturnValueOnce(first.promise).mockResolvedValueOnce(undefined);
    service.readSnapshot.mockResolvedValueOnce(snapshot(9));

    const { result } = renderHook(() => useWorkspaceController(access, connection));
    await waitFor(() => expect(service.loadActiveDraft).toHaveBeenCalledTimes(1));
    expect(service.readSnapshot).not.toHaveBeenCalled();

    await act(async () => { await result.current.refreshData(); });
    await act(async () => {
      if (oldOutcome === "success") first.resolve({
        "draft-kind": "tournament-drafts", "target-id": "fixture-stale",
        document: { "base-revision": 7 } as TournamentDraftDocument,
      });
      else first.reject(new Error("古い下書き一覧の合成エラー"));
    });

    expect(service.readSnapshot).toHaveBeenCalledTimes(1);
    expect(service.confirmRevision).toHaveBeenCalledExactlyOnceWith(9);
    expect(service.restoreDraft).not.toHaveBeenCalled();
    expect(service.replaceParts).toHaveBeenCalledTimes(1);
    expect(result.current.data["cloudflare-preview-revision"]).toBe(9);
    expect(result.current.activeDraft).toBeUndefined();
    expect(result.current.error).toBe("");
    expect(result.current.loadState).toBe("ready");
    expect(result.current.isLoading).toBe(false);
  });


  it.each(["success", "failure"] as const)("古い下書き復元が後から終了しても新しい画面を維持する (%s)", async (oldResult) => {
    const first = deferred<{ data: WorkspaceData; parts: PartsData; navigation: { page: "matches"; id: string; token: string } }>();
    service.loadActiveDraft.mockResolvedValueOnce({ "draft-kind": "tournament-drafts", document: { "base-revision": 1 } })
      .mockResolvedValueOnce(undefined);
    service.readSnapshot.mockResolvedValueOnce(snapshot(1)).mockResolvedValueOnce(snapshot(2));
    service.restoreDraft.mockReturnValueOnce(first.promise);

    const { result } = renderHook(() => useWorkspaceController(access, connection));
    await waitFor(() => expect(service.restoreDraft).toHaveBeenCalledTimes(1));

    await act(async () => { await result.current.refreshData(); });
    expect(result.current.data["cloudflare-preview-revision"]).toBe(2);
    const currentPage = result.current.currentPage;

    await act(async () => {
      if (oldResult === "success") first.resolve({
        data: data(1), parts: workspaceEmptyParts(),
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
    const { result } = renderHook(() => useWorkspaceController(access, connection));
    await waitFor(() => expect(result.current.loadState).toBe("failed"));
    expect(result.current.error).toBe("最新の復元エラー");
    expect(result.current.data["cloudflare-preview-revision"]).toBeUndefined();
    expect(service.replaceParts).not.toHaveBeenCalled();
  });

  it("確定パーツだけの取得失敗では現在版を保持し、再試行の成功だけを端末へ反映する", async () => {
    service.readSnapshot.mockResolvedValueOnce(snapshot(1)).mockResolvedValueOnce(snapshot(2)).mockResolvedValueOnce(snapshot(3));
    const approved = workspaceEmptyParts("fixture-1");
    const recovered = workspaceEmptyParts("fixture-3");
    service.readParts.mockResolvedValueOnce(approved)
      .mockRejectedValueOnce(new Error("パーツ取得の合成エラー"))
      .mockResolvedValueOnce(recovered);

    const { result } = renderHook(() => useWorkspaceController(access, connection));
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
    const newest = workspaceEmptyParts("fixture-new");
    service.readSnapshot.mockResolvedValueOnce(snapshot(1)).mockResolvedValueOnce(snapshot(2));
    service.readParts.mockReturnValueOnce(old.promise).mockResolvedValueOnce(newest);

    const { result } = renderHook(() => useWorkspaceController(access, connection));
    await waitFor(() => expect(service.readParts).toHaveBeenCalledTimes(1));
    expect(result.current.isLoading).toBe(true);
    expect(service.replaceParts).not.toHaveBeenCalled();

    await act(async () => { await result.current.refreshData(); });
    await act(async () => {
      if (oldOutcome === "success") old.resolve(workspaceEmptyParts("fixture-old"));
      else old.reject(new Error("古いパーツ取得の合成エラー"));
    });
    expect(result.current.loadState).toBe("ready");
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBe("");
    expect(result.current.data["cloudflare-preview-revision"]).toBe(2);
    expect(result.current.partsData).toBe(newest);
    expect(service.replaceParts.mock.calls).toEqual([[newest]]);
  });

  it("公開版の照合が失敗したとき下書きを未適用のまま保ち、再試行で復元する", async () => {
    const pendingCheck = deferred<void>();
    const approved = workspaceEmptyParts("fixture-1");
    const recovered = workspaceEmptyParts("fixture-3");
    const id = "fixture-tournament";
    const opened: WorkspaceData = { ...data(3), tournaments: [{
      tournament: {
        "tournament-id": id, "tournament-name": "合成の大会下書き", "held-on": "2026-12-01",
        "participant-ids": [], "preliminary-league-count": 1, "preliminary-match-count": 1,
        "finals-advance-mode": "standard", "preliminary-groups": {}, "group-janken-orders": {},
        "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": "", "placement-player-ids": [],
        "bey-entries": {}, "finalized-at": "", "created-at": "", "updated-at": "", revision: 1,
      },
      matches: [],
    }] };
    service.loadActiveDraft.mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ "draft-kind": "tournament-drafts", document: { "base-revision": 2 } })
      .mockResolvedValueOnce({ "draft-kind": "tournament-drafts", document: { "base-revision": 3 } });
    service.readSnapshot.mockResolvedValueOnce(snapshot(1)).mockResolvedValueOnce(snapshot(2)).mockResolvedValueOnce(snapshot(3));
    service.readParts.mockResolvedValueOnce(approved).mockResolvedValueOnce(workspaceEmptyParts("fixture-2")).mockResolvedValueOnce(recovered);
    service.confirmRevision.mockResolvedValueOnce(undefined).mockReturnValueOnce(pendingCheck.promise);
    service.restoreDraft.mockResolvedValueOnce({
      data: opened, parts: recovered, navigation: { page: "matches", id, token: "fixture-draft-token" },
    });

    const { result } = renderHook(() => useWorkspaceController(access, connection));
    await waitFor(() => expect(result.current.loadState).toBe("ready"));
    const previousPage = result.current.currentPage;
    let reload!: Promise<void>;
    act(() => { reload = result.current.refreshData(); });
    await waitFor(() => expect(service.confirmRevision).toHaveBeenLastCalledWith(2));
    expect(result.current.isLoading).toBe(true);
    expect(result.current.data["cloudflare-preview-revision"]).toBe(1);
    expect(service.restoreDraft).not.toHaveBeenCalled();
    expect(service.replaceParts.mock.calls).toEqual([[approved]]);

    await act(async () => {
      pendingCheck.reject(new Error("公開版が途中で更新されました"));
      await reload;
    });
    expect(result.current.loadState).toBe("failed");
    expect(result.current.error).toBe("公開版が途中で更新されました");
    expect(result.current.data["cloudflare-preview-revision"]).toBe(1);
    expect(result.current.partsData).toBe(approved);
    expect(result.current.currentPage).toBe(previousPage);
    expect(result.current.selectedTournamentId).toBe("");
    expect(service.restoreDraft).not.toHaveBeenCalled();
    expect(service.replaceParts.mock.calls).toEqual([[approved]]);

    await act(async () => { await result.current.refreshData(); });
    expect(service.confirmRevision.mock.calls).toEqual([[1], [2], [3]]);
    expect(service.restoreDraft).toHaveBeenCalledTimes(1);
    expect(result.current.loadState).toBe("ready");
    expect(result.current.error).toBe("");
    expect(result.current.data).toBe(opened);
    expect(result.current.partsData).toBe(recovered);
    expect(result.current.currentPage).toBe("matches");
    expect(result.current.selectedTournamentId).toBe(id);
    expect(service.replaceParts.mock.calls).toEqual([[approved], [recovered]]);
  });

  it("画面を離れた後に照合が終わっても端末にパーツを書かない", async () => {
    const pendingCheck = deferred<void>();
    service.readSnapshot.mockResolvedValueOnce(snapshot(1));
    service.confirmRevision.mockReturnValueOnce(pendingCheck.promise);
    const { unmount } = renderHook(() => useWorkspaceController(access, connection));
    await waitFor(() => expect(service.confirmRevision).toHaveBeenCalledExactlyOnceWith(1));
    unmount();
    await act(async () => { pendingCheck.resolve(undefined); });
    expect(service.replaceParts).not.toHaveBeenCalled();
    expect(service.restoreDraft).not.toHaveBeenCalled();
  });
});

describe("端末復元後の編集基準", () => {
  it.each([true, false])("確定版との照合が成功した復元だけを次の一時保存の基準にする (%s)", async restoreSucceeds => {
    const id = "fixture-terminal-restored-notice";
    const notice = {
      "notice-id": id, "published-on": "2026-12-01",
      title: "公開時のお知らせ", url: "", "created-at": "2026-12-01", "updated-at": "2026-12-01",
    };
    const oldData = { ...data(7), notices: [notice] };
    const restoredData = { ...data(8), notices: [{ ...notice, title: "復元したお知らせ", "updated-at": "2026-12-02" }] };
    const oldParts = workspaceEmptyParts("fixture-old");
    const restoredParts = workspaceEmptyParts("fixture-restored");
    service.readSnapshot.mockResolvedValueOnce({ ...snapshot(7), loadedData: oldData });
    service.readConfirmed.mockResolvedValueOnce({ state: "ready", data: restoredData });
    service.readParts.mockResolvedValueOnce(oldParts).mockResolvedValueOnce(restoredParts);
    if (!restoreSucceeds) service.confirmRevision.mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("復元中に公開版が変更されました。"));
    service.saveMasterDraft.mockResolvedValueOnce({ "draft-token": "fixture-notice-token" });

    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      const { result } = renderHook(() => useWorkspaceController(access, connection));
      await waitFor(() => expect(result.current.loadState).toBe("ready"));
      expect(result.current.data.notices).toEqual(oldData.notices);
      await act(async () => {
        if (restoreSucceeds) await result.current.handleRestoreTerminalDataFromCloud();
        else await expect(result.current.handleRestoreTerminalDataFromCloud()).rejects.toThrow("復元中に公開版が変更されました");
      });

      const expected = restoreSucceeds
        ? { revision: 8, data: restoredData, parts: restoredParts }
        : { revision: 7, data: oldData, parts: oldParts };
      expect(service.confirmRevision.mock.calls).toEqual([[7], [8]]);
      expect(ensurePrivateDataKeyDocument).not.toHaveBeenCalled();
      expect(service.replaceParts.mock.calls).toEqual(restoreSucceeds ? [[oldParts], [restoredParts]] : [[oldParts]]);
      expect(result.current.data["cloudflare-preview-revision"]).toBe(expected.revision);
      expect(result.current.data.notices).toEqual(expected.data.notices);
      expect(result.current.partsData).toBe(expected.parts);
      expect(service.readSnapshot).toHaveBeenCalledTimes(1);
      expect(service.saveMasterDraft).not.toHaveBeenCalled();

      const baseTargetKey = await draftTargetKey({ kind: "notice-drafts", id, base: expected });
      await act(async () => {
        await result.current.handleSaveNotice({ "notice-id": id, "published-on": notice["published-on"], title: "編集したお知らせ", url: "" });
      });
      expect(service.saveMasterDraft).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        uid: access.uid, id, baseRevision: expected.revision, baseTargetKey, expectedToken: undefined,
        value: { kind: "notice", notice: expect.objectContaining({ "notice-id": id, title: "編集したお知らせ" }) },
      }));
      expect(result.current.data.notices.at(0)?.title).toBe("編集したお知らせ");
      expect(service.readSnapshot).toHaveBeenCalledTimes(1);
    } finally {
      confirm.mockRestore();
    }
  });
});

describe("端末復元のセッション切替", () => {
  it.each([
    ["unmount", "success"],
    ["reload", "success"],
    ["reload", "failure"],
  ] as const)("処理を離れた後の復元結果は端末へ書き込まない (%s, %s)", async (interruption, outcome) => {
    const late = deferred<void>();
    const originalParts = workspaceEmptyParts("fixture-original");
    const restoredParts = workspaceEmptyParts("fixture-stale");
    const newestParts = workspaceEmptyParts("fixture-newest");
    service.readSnapshot.mockResolvedValueOnce(snapshot(7)).mockResolvedValueOnce(snapshot(9));
    service.readConfirmed.mockResolvedValueOnce({ state: "ready", data: data(8) });
    service.readParts.mockResolvedValueOnce(originalParts).mockResolvedValueOnce(restoredParts).mockResolvedValueOnce(newestParts);
    service.confirmRevision.mockResolvedValueOnce(undefined).mockReturnValueOnce(late.promise);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);

    try {
      const { result, unmount } = renderHook(() => useWorkspaceController(access, connection));
      await waitFor(() => expect(result.current.loadState).toBe("ready"));
      let restoring!: Promise<void>;
      act(() => { restoring = result.current.handleRestoreTerminalDataFromCloud(); });
      const outcomePromise = restoring.then(() => ({ ok: true }), (error: unknown) => ({ ok: false, error }));
      await waitFor(() => expect(service.confirmRevision).toHaveBeenLastCalledWith(8));
      expect(service.replaceParts.mock.calls).toEqual([[originalParts]]);
      if (interruption === "unmount") unmount();
      else {
        await act(async () => { await result.current.refreshData(); });
        expect(result.current.data["cloudflare-preview-revision"]).toBe(9);
      }

      await act(async () => {
        if (outcome === "success") late.resolve(undefined);
        else late.reject(new Error("もう表示しない復元エラー"));
        await outcomePromise;
      });
      await expect(outcomePromise).resolves.toEqual({ ok: true });
      expect(service.replaceParts.mock.calls).toEqual(interruption === "reload"
        ? [[originalParts], [newestParts]]
        : [[originalParts]]);
      expect(service.saveMasterDraft).not.toHaveBeenCalled();
      if (interruption === "reload") {
        expect(result.current.data["cloudflare-preview-revision"]).toBe(9);
        expect(result.current.partsData).toBe(newestParts);
        expect(result.current.error).toBe("");
        expect(result.current.status).toBe("");
        expect(result.current.isBusy).toBe(false);
      }
    } finally {
      confirm.mockRestore();
    }
  });
});

describe("統計計算と管理画面のセッション", () => {
  it.each([
    ["same", "success"],
    ["unmount", "success"],
    ["reload", "success"],
    ["reload", "failure"],
    ["same", "failure"],
  ] as const)("使用中の画面だけ統計結果やエラーを反映する (%s, %s)", async (interruption, outcome) => {
    const pending = deferred<PublicStatisticsData>();
    const settings = { tournament: 1, month: 5, cumulative: 10 };
    const generated: PublicStatisticsData = {
      version: 1, "generated-at": "2026-12-13T00:00:00Z", settings, tournaments: [], months: [], cumulative: null,
    };
    const previousDraft = { "source-key": "fixture-previous", data: { ...generated, "generated-at": "2026-12-12T00:00:00Z" } };
    const calculationError = "合成の統計計算エラー";
    service.readSnapshot.mockResolvedValueOnce(snapshot(7)).mockResolvedValueOnce(snapshot(9));
    const sourceParts = workspaceEmptyParts("fixture-parts-7");
    service.readParts.mockResolvedValueOnce(sourceParts).mockResolvedValueOnce(workspaceEmptyParts("fixture-parts-9"));
    service.generateStatistics.mockReturnValueOnce(pending.promise);
    saveStatisticsDraft(previousDraft);

    try {
      const { result, unmount } = renderHook(() => useWorkspaceController(access, connection));
      await waitFor(() => expect(result.current.loadState).toBe("ready"));
      let calculating!: Promise<void>;
      act(() => { calculating = result.current.handleGenerateStatistics(settings); });
      expect(service.generateStatistics).toHaveBeenCalledExactlyOnceWith([], sourceParts, settings, expect.any(String));
      expect(loadStatisticsDraft()).toEqual(previousDraft);

      if (interruption === "unmount") unmount();
      if (interruption === "reload") {
        await act(async () => { await result.current.refreshData(); });
        expect(result.current.data["cloudflare-preview-revision"]).toBe(9);
      }
      await act(async () => {
        if (outcome === "success") pending.resolve(generated);
        else pending.reject(new Error(calculationError));
        await calculating;
      });

      if (interruption === "same" && outcome === "success") {
        const stored = { "source-key": "fixture-parts-7", data: generated };
        expect(loadStatisticsDraft()).toEqual(stored);
        expect(result.current.statisticsDraft).toEqual(stored);
        expect(result.current.status).toContain("統計データを生成しました");
      } else {
        expect(loadStatisticsDraft()).toEqual(previousDraft);
        if (interruption !== "unmount") {
          expect(result.current.statisticsDraft).toEqual(previousDraft);
          expect(result.current.status).toBe("");
          expect(result.current.error).toBe(interruption === "same" ? calculationError : "");
        }
      }
      if (interruption !== "unmount") expect(result.current.isBusy).toBe(false);
    } finally {
      localStorage.removeItem("rate-sen-statistics-draft-v1");
    }
  });
});

describe("パーツ一時保存と管理画面のセッション", () => {
  it("パーツの比較値を計算中に画面を離れた場合は一時保存を送らない", async () => {
    const pendingKey = deferred<ArrayBuffer>();
    const digest = vi.spyOn(crypto.subtle, "digest").mockReturnValueOnce(pendingKey.promise);
    service.readSnapshot.mockResolvedValueOnce(snapshot(7));
    service.saveMasterDraft.mockResolvedValueOnce({ "draft-token": "fixture-unused-token" });
    try {
      const { result, unmount } = renderHook(() => useWorkspaceController(access, connection));
      await waitFor(() => expect(result.current.loadState).toBe("ready"));
      let saving!: Promise<void>;
      act(() => { saving = result.current.handleSavePartsDraft(workspaceEmptyParts("fixture-edit"), true); });
      expect(digest).toHaveBeenCalledTimes(1);
      expect(service.saveMasterDraft).not.toHaveBeenCalled();
      unmount();
      await act(async () => {
        pendingKey.resolve(new ArrayBuffer(32));
        await saving;
      });
      expect(service.saveMasterDraft).not.toHaveBeenCalled();
      expect(service.writeLocalParts).not.toHaveBeenCalled();
      expect(service.readPublicationSession).not.toHaveBeenCalled();
    } finally {
      digest.mockRestore();
    }
  });

  it.each([
    ["same", "success", false],
    ["same", "success", true],
    ["unmount", "success", false],
    ["reload", "success", true],
    ["reload", "failure", true],
  ] as const)("使用中の画面だけパーツ下書きの結果を反映する (%s, %s, %s)", async (interruption, outcome, shouldPublish) => {
    const pending = deferred<{ "draft-token": string }>();
    const originalParts = workspaceEmptyParts("fixture-original");
    const editedParts = workspaceEmptyParts("fixture-edited");
    const newestParts = workspaceEmptyParts("fixture-newest");
    service.readSnapshot.mockResolvedValueOnce(snapshot(7)).mockResolvedValueOnce(snapshot(9));
    service.readParts.mockResolvedValueOnce(originalParts).mockResolvedValueOnce(newestParts);
    service.saveMasterDraft.mockReturnValueOnce(pending.promise);
    service.writeLocalParts.mockImplementation((updated) => updated);
    service.readPublicationSession.mockReturnValue(undefined);

    const { result, unmount } = renderHook(() => useWorkspaceController(access, connection));
    await waitFor(() => expect(result.current.loadState).toBe("ready"));
    let saving!: Promise<void>;
    act(() => { saving = result.current.handleSavePartsDraft(editedParts, shouldPublish); });
    const settled = saving.then(() => ({ ok: true }), (error: unknown) => ({ ok: false, error }));
    await waitFor(() => expect(service.saveMasterDraft).toHaveBeenCalledTimes(1));
    expect(service.writeLocalParts).not.toHaveBeenCalled();
    expect(service.readPublicationSession).not.toHaveBeenCalled();

    if (interruption === "unmount") unmount();
    if (interruption === "reload") {
      await act(async () => { await result.current.refreshData(); });
      expect(result.current.data["cloudflare-preview-revision"]).toBe(9);
    }
    await act(async () => {
      if (outcome === "success") pending.resolve({ "draft-token": "fixture-parts-draft" });
      else pending.reject(new Error("古いパーツ保存エラー"));
      await settled;
    });
    await expect(settled).resolves.toEqual({ ok: true });
    expect(service.saveMasterDraft).toHaveBeenCalledTimes(1);
    if (interruption === "same") {
      expect(service.writeLocalParts).toHaveBeenCalledTimes(1);
      expect(result.current.partsData).toBe(service.writeLocalParts.mock.results[0]?.value);
      expect(result.current.partsDirty).toBe(true);
      expect(service.readPublicationSession).toHaveBeenCalledTimes(shouldPublish ? 1 : 0);
    } else {
      expect(service.writeLocalParts).not.toHaveBeenCalled();
      expect(service.readPublicationSession).not.toHaveBeenCalled();
      if (interruption === "reload") {
        expect(result.current.partsData).toBe(newestParts);
        expect(result.current.partsDirty).toBe(false);
        expect(result.current.activeDraft).toBeUndefined();
        expect(result.current.error).toBe("");
        expect(result.current.status).toBe("");
        expect(result.current.isBusy).toBe(false);
      }
    }
  });
});

describe("選手一時保存のセッション切替", () => {
  const id = "fixture-player-session";
  const original = { ...tournamentPlayer(id, "元の選手"), "created-by-uid": "fixture-owner" };
  const newest = { ...original, "player-name": "再読込後の選手" };
  const edited = { ...original, "player-name": "編集中の選手", "created-by-uid": "fixture-untrusted-input" };
  const credential = { "player-id": id, "login-id": "fixture-login", password: "synthetic-not-a-credential" };

  it.each([
    ["save", "unmount"], ["delete", "unmount"],
    ["save", "reload"], ["delete", "reload"],
  ] as const)("古い選手計算が終了しても未送信の下書きを開始しない (%s, %s)", async (operation, interruption) => {
    const calculation = deferred<void>();
    service.recalculate.mockImplementationOnce(async (draft: WorkspaceData) => {
      await calculation.promise;
      return draft;
    });
    service.readSnapshot
      .mockResolvedValueOnce({ ...snapshot(7), loadedData: { ...data(7), players: [original] } })
      .mockResolvedValueOnce({ ...snapshot(9), loadedData: { ...data(9), players: [newest] } });
    service.saveMasterDraft.mockResolvedValue({ "draft-token": "fixture-player-draft" });
    service.readPublicationSession.mockReturnValue(undefined);

    const { result, unmount } = renderHook(() => useWorkspaceController(access, connection));
    await waitFor(() => expect(result.current.loadState).toBe("ready"));
    let saving!: Promise<void>;
    act(() => {
      saving = operation === "save"
        ? result.current.handleSavePlayerDraft(edited, credential, true)
        : result.current.handleDeletePlayerDraft(id);
    });
    expect(service.recalculate).toHaveBeenCalledTimes(1);
    expect(service.saveMasterDraft).not.toHaveBeenCalled();
    if (interruption === "unmount") unmount();
    else await act(async () => { await result.current.refreshData(); });
    await act(async () => {
      calculation.resolve(undefined);
      await saving;
    });

    expect(service.saveMasterDraft).not.toHaveBeenCalled();
    expect(service.readPublicationSession).not.toHaveBeenCalled();
    if (interruption === "reload") {
      expect(result.current.data.players).toEqual([newest]);
      expect(result.current.data["cloudflare-preview-revision"]).toBe(9);
      expect(result.current.pendingCredentials).toEqual([]);
      expect(result.current.activeDraft).toBeUndefined();
      expect(result.current.status).toBe("");
      expect(result.current.error).toBe("");
    }
  });

  it.each([
    ["save", "same", "success", false],
    ["save", "same", "success", true],
    ["delete", "same", "success", false],
    ["save", "same", "failure", false],
    ["delete", "same", "failure", false],
    ["save", "reload", "success", true],
    ["save", "reload", "failure", true],
    ["delete", "reload", "success", false],
    ["delete", "reload", "failure", false],
  ] as const)("使用中の選手操作だけを反映する (%s, %s, %s, %s)", async (operation, session, outcome, shouldPublish) => {
    const write = deferred<{ "draft-token": string }>();
    service.readSnapshot
      .mockResolvedValueOnce({ ...snapshot(7), loadedData: { ...data(7), players: [original] }, committed: [original] })
      .mockResolvedValueOnce({ ...snapshot(9), loadedData: { ...data(9), players: [newest] }, committed: [newest] });
    service.saveMasterDraft.mockReturnValueOnce(write.promise);
    service.readPublicationSession.mockReturnValue(undefined);

    const { result } = renderHook(() => useWorkspaceController(access, connection));
    await waitFor(() => expect(result.current.loadState).toBe("ready"));
    let saving!: Promise<void>;
    act(() => {
      saving = operation === "save"
        ? result.current.handleSavePlayerDraft(edited, credential, shouldPublish)
        : result.current.handleDeletePlayerDraft(id);
    });
    const failure = new Error("選手下書きの合成エラー");
    const settled = saving.then(() => undefined, (error: unknown) => error);
    await waitFor(() => expect(service.saveMasterDraft).toHaveBeenCalledTimes(1));
    expect(service.saveMasterDraft).toHaveBeenCalledWith(expect.objectContaining({
      uid: access.uid, id, baseRevision: 7,
      value: { kind: "player", "base-player-key": playerDraftBaseKey(original), player: operation === "save"
        ? { ...edited, "created-by-uid": original["created-by-uid"] } : null },
    }));
    expect(JSON.stringify(service.saveMasterDraft.mock.calls)).not.toContain(credential.password);
    expect(result.current.data.players).toEqual([original]);
    if (session === "reload") await act(async () => { await result.current.refreshData(); });
    await act(async () => {
      if (outcome === "success") write.resolve({ "draft-token": "fixture-player-draft" });
      else write.reject(failure);
      await settled;
    });

    expect(service.saveMasterDraft).toHaveBeenCalledTimes(1);
    expect(result.current.isBusy).toBe(false);
    if (session === "reload") {
      expect(result.current.data["cloudflare-preview-revision"]).toBe(9);
      expect(result.current.data.players).toEqual([newest]);
      expect(result.current.pendingCredentials).toEqual([]);
      expect(result.current.activeDraft).toBeUndefined();
      expect(result.current.status).toBe("");
      expect(result.current.error).toBe("");
      await expect(settled).resolves.toBeUndefined();
      expect(service.readPublicationSession).not.toHaveBeenCalled();
    } else if (outcome === "failure") {
      expect(result.current.data.players).toEqual([original]);
      expect(result.current.pendingCredentials).toEqual([]);
      expect(result.current.activeDraft).toBeUndefined();
      expect(result.current.error).toBe(failure.message);
      await expect(settled).resolves.toBe(failure);
      expect(service.readPublicationSession).not.toHaveBeenCalled();
    } else {
      expect(result.current.data.players).toEqual(operation === "save" ? [{ ...edited, "created-by-uid": original["created-by-uid"] }] : []);
      expect(result.current.pendingCredentials).toEqual(operation === "save" ? [credential] : []);
      expect(result.current.activeDraft).toMatchObject({ "target-id": id, document: { "draft-token": "fixture-player-draft" } });
      expect(service.readPublicationSession).toHaveBeenCalledTimes(shouldPublish ? 1 : 0);
    }
  });
});

describe("お知らせ一時保存のセッション切替", () => {
  const id = "fixture-notice-session";
  const initial = {
    "notice-id": id, "published-on": "2026-12-01", title: "元のお知らせ",
    url: "", "created-at": "2026-12-01", "updated-at": "2026-12-01",
  };
  const replacement = { ...initial, title: "再読込後のお知らせ" };

  it.each(["save", "delete"] as const)("終了後は送信前のお知らせ下書きを開始しない (%s)", async operation => {
    service.readSnapshot.mockResolvedValueOnce({ ...snapshot(7), loadedData: { ...data(7), notices: [initial] } });
    service.saveMasterDraft.mockResolvedValue({ "draft-token": "fixture-notice-draft" });
    const pendingKey = deferred<ArrayBuffer>();
    const digest = vi.spyOn(globalThis.crypto.subtle, "digest").mockReturnValueOnce(pendingKey.promise);
    try {
      const { result, unmount } = renderHook(() => useWorkspaceController(access, connection));
      await waitFor(() => expect(result.current.loadState).toBe("ready"));
      let saving!: Promise<void>;
      act(() => {
        saving = operation === "save"
          ? result.current.handleSaveNotice({ ...initial, title: "編集中のお知らせ" }, true)
          : result.current.handleDeleteNotice(id);
      });
      expect(digest).toHaveBeenCalledTimes(1);
      expect(service.saveMasterDraft).not.toHaveBeenCalled();
      unmount();
      await act(async () => {
        pendingKey.resolve(new ArrayBuffer(32));
        await saving;
      });
      expect(service.saveMasterDraft).not.toHaveBeenCalled();
      expect(service.readPublicationSession).not.toHaveBeenCalled();
    } finally {
      digest.mockRestore();
    }
  });

  it.each([
    ["save", "same", "success", false],
    ["save", "same", "success", true],
    ["delete", "same", "success", false],
    ["delete", "same", "failure", false],
    ["save", "reload", "success", true],
    ["save", "reload", "failure", true],
    ["delete", "reload", "success", false],
    ["delete", "reload", "failure", false],
  ] as const)("使用中のお知らせ操作だけを反映する (%s, %s, %s, %s)", async (operation, session, outcome, shouldPublish) => {
    const pending = deferred<{ "draft-token": string }>();
    service.readSnapshot
      .mockResolvedValueOnce({ ...snapshot(7), loadedData: { ...data(7), notices: [initial] } })
      .mockResolvedValueOnce({ ...snapshot(9), loadedData: { ...data(9), notices: [replacement] } });
    service.saveMasterDraft.mockReturnValueOnce(pending.promise);
    service.readPublicationSession.mockReturnValue(undefined);

    const { result } = renderHook(() => useWorkspaceController(access, connection));
    await waitFor(() => expect(result.current.loadState).toBe("ready"));
    let saving!: Promise<void>;
    act(() => {
      saving = operation === "save"
        ? result.current.handleSaveNotice({ ...initial, title: "編集中のお知らせ" }, shouldPublish)
        : result.current.handleDeleteNotice(id);
    });
    const failure = new Error("お知らせの一時保存に失敗しました");
    const settled = saving.then(() => undefined, (error: unknown) => error);
    await waitFor(() => expect(service.saveMasterDraft).toHaveBeenCalledTimes(1));
    expect(service.saveMasterDraft).toHaveBeenCalledWith(expect.objectContaining({
      uid: access.uid, id, baseRevision: 7,
      value: { kind: "notice", notice: operation === "save" ? expect.objectContaining({ title: "編集中のお知らせ" }) : null },
    }));
    expect(result.current.data.notices).toEqual([initial]);
    if (session === "reload") await act(async () => { await result.current.refreshData(); });
    await act(async () => {
      if (outcome === "success") pending.resolve({ "draft-token": "fixture-notice-draft" });
      else pending.reject(failure);
      await settled;
    });

    expect(service.saveMasterDraft).toHaveBeenCalledTimes(1);
    expect(result.current.isBusy).toBe(false);
    if (session === "reload") {
      expect(result.current.data["cloudflare-preview-revision"]).toBe(9);
      expect(result.current.data.notices).toEqual([replacement]);
      expect(result.current.activeDraft).toBeUndefined();
      expect(result.current.status).toBe("");
      expect(result.current.error).toBe("");
      await expect(settled).resolves.toBeUndefined();
      expect(service.readPublicationSession).not.toHaveBeenCalled();
    } else if (outcome === "failure") {
      expect(result.current.data.notices).toEqual([initial]);
      expect(result.current.activeDraft).toBeUndefined();
      expect(result.current.error).toBe(failure.message);
      await expect(settled).resolves.toBe(failure);
      expect(service.readPublicationSession).not.toHaveBeenCalled();
    } else {
      expect(result.current.data.notices.map(notice => notice.title)).toEqual(operation === "save" ? ["編集中のお知らせ"] : []);
      expect(result.current.activeDraft).toMatchObject({ "target-id": id, document: { "draft-token": "fixture-notice-draft" } });
      expect(service.readPublicationSession).toHaveBeenCalledTimes(shouldPublish ? 1 : 0);
    }
  });
});

describe("管理画面の入口から下書きの読み込みを再試行する", () => {
  it("合成ログイン後の読込エラーを表示し、再試行後に大会下書きを開く", async () => {
    const originalPath = window.location.pathname;
    const entry = "/fixture-workspace-flow";
    vi.stubEnv("VITE_WORKSPACE_ENTRY_PATH", entry);
    vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", connection.apiBaseUrl);
    vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "true");
    window.history.replaceState(null, "", entry);

    const user = { uid: access.uid } as User;
    let emitUser: (user: User | null) => void = () => {};
    vi.mocked(observeWorkspaceUser).mockImplementation(listener => {
      emitUser = listener;
      listener(null);
      return vi.fn();
    });
    vi.mocked(loadWorkspaceAccess).mockResolvedValue(access);
    vi.mocked(signInWorkspace).mockImplementation(async () => { emitUser(user); });
    vi.mocked(signOutWorkspace).mockImplementation(async () => { emitUser(null); });

    const tournamentId = "fixture-workspace-ui-cup";
    const tournamentName = "復元された合成大会";
    const recovered: WorkspaceData = { ...data(7), tournaments: [{
      tournament: {
        "tournament-id": tournamentId, "tournament-name": tournamentName, "held-on": "2026-12-01",
        "participant-ids": [], "preliminary-league-count": 1, "preliminary-match-count": 1,
        "finals-advance-mode": "standard", "preliminary-groups": {}, "group-janken-orders": {},
        "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": "",
        "placement-player-ids": [], "bey-entries": {}, "finalized-at": "", "created-at": "", "updated-at": "", revision: 1,
      },
      matches: [],
    }] };
    const draftParts = workspaceEmptyParts("fixture-ui-parts");
    service.readSnapshot.mockResolvedValue(snapshot(7));
    service.readParts.mockResolvedValue(draftParts);
    service.loadActiveDraft.mockResolvedValue({
      "draft-kind": "tournament-drafts", "target-id": tournamentId, document: { "base-revision": 7 },
    });
    service.restoreDraft.mockRejectedValueOnce(new Error("合成下書きの読み込みエラー")).mockResolvedValueOnce({
      data: recovered, parts: draftParts, navigation: { page: "matches", id: tournamentId, token: "fixture-ui-draft-token" },
    });
    try {
      render(<App />);
      const username = await screen.findByLabelText("ユーザーID");
      expect(screen.queryByRole("navigation", { name: "操作メニュー" })).not.toBeInTheDocument();
      expect(service.readSnapshot).not.toHaveBeenCalled();
      fireEvent.change(username, { target: { value: "fixture-manager" } });
      fireEvent.change(screen.getByLabelText("パスワード"), { target: { value: "synthetic-password" } });
      fireEvent.click(screen.getByRole("button", { name: "続行" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("合成下書きの読み込みエラー");
      expect(signInWorkspace).toHaveBeenCalledExactlyOnceWith("fixture-manager", "synthetic-password");
      expect(loadWorkspaceAccess).toHaveBeenCalledExactlyOnceWith(access.uid);
      expect(screen.queryByRole("navigation", { name: "操作メニュー" })).not.toBeInTheDocument();
      expect(service.replaceParts).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "再読み込み" }));
      expect(await screen.findByRole("navigation", { name: "操作メニュー" })).toBeInTheDocument();
      expect(screen.queryByText("合成下書きの読み込みエラー")).not.toBeInTheDocument();
      // ワークスペースのナビは表示済みでも、大会・試合結果の画面は初回の遅延読み込みが残ります。
      const selected = await screen.findAllByRole("option", { name: new RegExp(tournamentName), selected: true }, { timeout: 3000 });
      expect(selected.every(option => option.getAttribute("value") === tournamentId)).toBe(true);
      expect(screen.queryByText("この大会は閲覧専用です。結果の変更はできません。")).not.toBeInTheDocument();
      expect(service.restoreDraft).toHaveBeenCalledTimes(2);
      fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));
      expect(await screen.findByRole("heading", { name: "認証が必要です" })).toBeInTheDocument();
      expect(screen.queryByRole("navigation", { name: "操作メニュー" })).not.toBeInTheDocument();
    } finally {
      vi.unstubAllEnvs();
      window.history.replaceState(null, "", originalPath);
    }
  });
});

it("一時保存した大会を再ログイン後に読み込み、公開時の原本を変えない", async () => {
  const originalPath = window.location.pathname;
  const entry = "/fixture-workspace-roundtrip";
  vi.stubEnv("VITE_WORKSPACE_ENTRY_PATH", entry);
  vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", connection.apiBaseUrl);
  vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "true");
  window.history.replaceState(null, "", entry);

  const user = { uid: access.uid } as User;
  let emitUser: (user: User | null) => void = () => {};
  vi.mocked(observeWorkspaceUser).mockImplementation(listener => {
    emitUser = listener;
    listener(null);
    return vi.fn();
  });
  vi.mocked(loadWorkspaceAccess).mockResolvedValue(access);
  vi.mocked(signInWorkspace).mockImplementation(async () => { emitUser(user); });
  vi.mocked(signOutWorkspace).mockImplementation(async () => { emitUser(null); });

  const id = "fixture-roundtrip-tournament";
  const draftName = "保存した合成大会";
  const publishedName = "公開時の合成大会";
  const original: WorkspaceData = { ...data(7), tournaments: [{
    tournament: {
      "tournament-id": id, "tournament-name": publishedName, "held-on": "2026-12-01",
      "participant-ids": [], "preliminary-league-count": 1, "preliminary-match-count": 1,
      "finals-advance-mode": "standard", "preliminary-groups": {}, "group-janken-orders": {},
      "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": "",
      "placement-player-ids": [], "bey-entries": {}, "finalized-at": "", "created-at": "", "updated-at": "", revision: 1,
    },
    matches: [],
  }] };
  const working = structuredClone(original);
  working.tournaments[0].tournament["tournament-name"] = draftName;
  service.readSnapshot.mockResolvedValueOnce({ ...snapshot(7), loadedData: working })
    .mockImplementation(async () => ({ ...snapshot(7), loadedData: structuredClone(original) }));

  let serverRecord: ActiveWorkspaceDraft | undefined;
  service.loadActiveDraft.mockImplementation(async () => serverRecord && structuredClone(serverRecord));
  service.writeDraft.mockImplementation(async (uid: string, collection: string, target: string, doc: TournamentDraftDocument) => {
    expect([uid, collection, target]).toEqual([access.uid, "tournament-drafts", id]);
    serverRecord = { "draft-kind": "tournament-drafts", "target-id": target, document: structuredClone(doc) };
    return doc;
  });
  const restore = await vi.importActual<typeof import("@workspace/features/workspace-drafts/applyWorkspaceDraftOnLoad")>(
    "@workspace/features/workspace-drafts/applyWorkspaceDraftOnLoad",
  );
  service.restoreDraft.mockImplementation(restore.applyWorkspaceDraftOnLoad);

  async function logIn() {
    fireEvent.change(await screen.findByLabelText("ユーザーID"), { target: { value: "fixture-manager" } });
    fireEvent.change(screen.getByLabelText("パスワード"), { target: { value: "synthetic-password" } });
    fireEvent.click(screen.getByRole("button", { name: "続行" }));
  }
  try {
    render(<App />);
    await logIn();
    fireEvent.click(await screen.findByRole("button", { name: "大会" }));
    fireEvent.click(await screen.findByRole("button", { name: "修正・復元" }));
    fireEvent.click(await screen.findByRole("button", { name: "一時保存" }));
    expect(await screen.findByText("大会情報をFirestoreへ一時保存しました。公開は行っていません。")).toBeInTheDocument();
    expect(service.writeDraft).toHaveBeenCalledTimes(1);
    expect(serverRecord?.document["base-revision"]).toBe(7);

    fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));
    expect(await screen.findByRole("heading", { name: "認証が必要です" })).toBeInTheDocument();
    await logIn();
    const selected = await screen.findAllByRole("option", { name: new RegExp(draftName), selected: true });
    expect(selected.every(option => option.getAttribute("value") === id)).toBe(true);
    expect(service.restoreDraft).toHaveBeenCalledTimes(1);
    expect(service.writeDraft).toHaveBeenCalledTimes(1);
    expect(original.tournaments[0].tournament["tournament-name"]).toBe(publishedName);
  } finally {
    vi.unstubAllEnvs();
    window.history.replaceState(null, "", originalPath);
  }
});
