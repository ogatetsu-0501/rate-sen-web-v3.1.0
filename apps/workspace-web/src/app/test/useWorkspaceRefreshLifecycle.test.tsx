import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useWorkspaceRefreshLifecycle } from "../useWorkspaceRefreshLifecycle";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((ok, no) => { resolve = ok; reject = no; });
  return { promise, resolve, reject };
}

it("先に始まった再読込の結果は最新の空データと通知を上書きしない", async () => {
  const older = deferred<{ revision: number }>();
  const latest = deferred<{ revision: number }>();
  const prepare = vi.fn((_current: () => boolean) => older.promise).mockReturnValueOnce(older.promise).mockReturnValueOnce(latest.promise);
  const applyPrepared = vi.fn((_result: { revision: number }) => "empty" as const);
  const setError = vi.fn(), setStatus = vi.fn();
  const { result } = renderHook(() => useWorkspaceRefreshLifecycle({ prepare, applyPrepared, setError, setStatus }));
  const firstIsCurrent = prepare.mock.calls[0][0];
  expect(firstIsCurrent()).toBe(true);
  let refresh!: Promise<void>;
  act(() => { refresh = result.current.refreshData(); });
  expect(firstIsCurrent()).toBe(false);
  expect(result.current.isLoading).toBe(true);
  await act(async () => { latest.resolve({ revision: 2 }); await refresh; });
  expect(result.current.isLoading).toBe(false);
  expect(result.current.loadState).toBe("empty");
  await act(async () => { older.resolve({ revision: 1 }); });
  expect(applyPrepared).toHaveBeenCalledExactlyOnceWith({ revision: 2 });
  expect(setError.mock.calls).toEqual([[""], [""]]);
  expect(setStatus.mock.calls).toEqual([[""], [""]]);
});

it("現在の失敗だけ通知し、専用の失敗状態で確定データの反映を止める", async () => {
  const pending = deferred<{ revision: number }>();
  const prepare = vi.fn(() => pending.promise);
  const applyPrepared = vi.fn();
  const setError = vi.fn(), setStatus = vi.fn();
  const { result } = renderHook(() => useWorkspaceRefreshLifecycle({ prepare, applyPrepared, setError, setStatus }));
  await act(async () => { pending.reject(new Error("合成の再読込失敗")); });
  expect(applyPrepared).not.toHaveBeenCalled();
  expect(result.current.isLoading).toBe(false);
  expect(result.current.loadState).toBe("failed");
  expect(setError.mock.calls).toEqual([[""], ["合成の再読込失敗"]]);
});

it("画面を離れた後の失敗は通知しない", async () => {
  const pending = deferred<{ revision: number }>();
  const prepare = vi.fn((_current: () => boolean) => pending.promise);
  const setError = vi.fn(), applyPrepared = vi.fn();
  const { unmount } = renderHook(() => useWorkspaceRefreshLifecycle({ prepare, applyPrepared, setError, setStatus: vi.fn() }));
  unmount();
  expect(prepare.mock.calls[0][0]()).toBe(false);
  await act(async () => { pending.reject(new Error("合成の離脱後エラー")); });
  expect(setError.mock.calls).toEqual([[""]]);
  expect(applyPrepared).not.toHaveBeenCalled();
});

it("現在の読み込みが必要なデータを返さなければ、待機ではなく再読み込み可能な失敗にする", async () => {
  const pending = deferred<{ revision: number } | undefined>();
  const setError = vi.fn();
  const applyPrepared = vi.fn();
  const { result } = renderHook(() => useWorkspaceRefreshLifecycle({
    prepare: () => pending.promise, applyPrepared, setError, setStatus: vi.fn(),
  }));
  expect(result.current.loadState).toBe("loading");
  expect(result.current.isLoading).toBe(true);
  await act(async () => pending.resolve(undefined));
  expect(applyPrepared).not.toHaveBeenCalled();
  expect(result.current.isLoading).toBe(false);
  expect(result.current.loadState).toBe("failed");
  expect(setError).toHaveBeenLastCalledWith("データを取得できませんでした。");
});
