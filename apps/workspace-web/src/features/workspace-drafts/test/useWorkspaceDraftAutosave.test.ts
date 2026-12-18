import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { saveWorkspaceDraft, WorkspaceStorageError } from "@workspace/lib/workspaceStore";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import { useWorkspaceDraftAutosave } from "../useWorkspaceDraftAutosave";

vi.mock("@workspace/lib/workspaceStore", async (importOriginal) => ({
  ...await importOriginal<typeof import("@workspace/lib/workspaceStore")>(), saveWorkspaceDraft: vi.fn(),
}));
const save = vi.mocked(saveWorkspaceDraft);
const fixture: WorkspaceData = { players: [], tournaments: [], notices: [], "rating-state": null };

function pendingSave() {
  let rejectSave: (error: Error) => void = () => { throw new Error("missing promise setup"); };
  const promise = new Promise<void>((_, reject) => { rejectSave = reject; });
  return { promise, reject: rejectSave };
}

afterEach(() => { save.mockReset(); });

describe("管理下書きの端末自動保存", () => {
  it("読み込み中や失敗時は端末へ書かない", () => {
    const setError = vi.fn();
    const { rerender } = renderHook(({ isLoading, loadState }) => {
      useWorkspaceDraftAutosave({ accountUid: "fixture-user", data: fixture, isLoading, loadState, setError });
    }, { initialProps: { isLoading: true, loadState: "loading" as "loading" | "failed" } });
    rerender({ isLoading: false, loadState: "failed" });
    expect(save).not.toHaveBeenCalled();
  });

  it("古い状態の保存失敗は無視し、最新の失敗だけを画面に渡す", async () => {
    const old = pendingSave();
    const current = pendingSave();
    save.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
    const setError = vi.fn();
    const { rerender } = renderHook(({ data }) => {
      useWorkspaceDraftAutosave({ accountUid: "fixture-user", data, isLoading: false, loadState: "ready", setError });
    }, { initialProps: { data: fixture } });
    const next: WorkspaceData = { ...fixture, "cloudflare-preview-revision": 2 };
    rerender({ data: next });
    expect(save).toHaveBeenLastCalledWith("fixture-user", next);
    await act(async () => { old.reject(new Error("old error")); });
    expect(setError).not.toHaveBeenCalled();
    await act(async () => { current.reject(new DOMException("synthetic storage diagnostic", "QuotaExceededError")); });
    expect(setError).toHaveBeenCalledExactlyOnceWith("端末内へ自動保存できませんでした。");
  });
  it("端末保存が定義した案内はそのまま表示する", async () => {
    const error = new WorkspaceStorageError("端末内データの保存が中断されました。");
    save.mockRejectedValueOnce(error);
    const setError = vi.fn();
    renderHook(() => useWorkspaceDraftAutosave({
      accountUid: "fixture-user", data: fixture, isLoading: false, loadState: "ready", setError,
    }));
    await act(async () => {});
    expect(setError).toHaveBeenCalledExactlyOnceWith(error.message);
  });
});
