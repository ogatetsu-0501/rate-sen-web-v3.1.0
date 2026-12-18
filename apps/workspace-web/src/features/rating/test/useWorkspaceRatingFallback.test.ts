import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deferred } from "@shared/test/fixtures/deferred";
import type { RatingState } from "@shared/types";
import { calculateRatingFallbackInWorker } from "@workspace/lib/workspaceWorkerClient";
import { useWorkspaceRatingFallback } from "../useWorkspaceRatingFallback";

vi.mock("@workspace/lib/workspaceWorkerClient", () => ({
  calculateRatingFallbackInWorker: vi.fn(),
}));

const calculate = vi.mocked(calculateRatingFallbackInWorker);
const result = { "0001": { rating: 1500, deviation: 350, volatility: 0.06 } };
const emptyData = { players: [], tournaments: [], "rating-state": null };

// 値が空のままでも、選手か大会の配列参照が変わると再計算が必要になる。
function renderReadyFallback(setError: (message: string) => void) {
  return renderHook(
    ({ data }) => useWorkspaceRatingFallback(data, "ready", setError),
    { initialProps: { data: emptyData } },
  );
}

describe("管理画面の暫定レート", () => {
  beforeEach(() => { calculate.mockReset(); });

  it("読み込み中はWorkerを起動しない", () => {
    const setError = vi.fn();
    const { result: view } = renderHook(() => useWorkspaceRatingFallback(emptyData, "loading", setError));
    expect(view.current).toEqual({});
    expect(calculate).not.toHaveBeenCalled();
  });

  it("公開レートがあれば優先し、Workerを起動しない", () => {
    const data = { ...emptyData, "rating-state": { version: 1, "last-tournament-id": "t1", "updated-at": "", players: result } };
    const setError = vi.fn();
    const { result: view } = renderHook(() => useWorkspaceRatingFallback(data, "ready", setError));
    expect(view.current).toBe(result);
    expect(calculate).not.toHaveBeenCalled();
  });

  it("レート未作成のときはWorkerの結果を表示する", async () => {
    calculate.mockResolvedValue(result);
    const setError = vi.fn();
    const { result: view } = renderHook(() => useWorkspaceRatingFallback(emptyData, "empty", setError));
    await waitFor(() => expect(view.current).toEqual(result));
    expect(setError).not.toHaveBeenCalled();
  });

  it("入力更新時に古い計算を中断し、後から返った結果を無視する", async () => {
    const firstCalculation = deferred<Record<string, RatingState>>();
    calculate.mockReturnValueOnce(firstCalculation.promise);
    const latest = { "0002": { rating: 1510, deviation: 330, volatility: 0.06 } };
    calculate.mockResolvedValueOnce(latest);
    const setError = vi.fn();
    const { result: view, rerender } = renderReadyFallback(setError);
    const firstSignal = calculate.mock.calls[0]?.[2];
    rerender({ data: { ...emptyData, players: [] } });
    expect(firstSignal?.aborted).toBe(true);
    await waitFor(() => expect(view.current).toEqual(latest));
    await act(async () => { firstCalculation.resolve(result); });
    expect(view.current).toEqual(latest);
    expect(setError).not.toHaveBeenCalled();
  });

  it("選手データを切り替えた直後から、再計算前の古い暫定レートを返さない", async () => {
    calculate.mockResolvedValueOnce(result);
    const nextCalculation = deferred<Record<string, RatingState>>();
    calculate.mockReturnValueOnce(nextCalculation.promise);
    const setError = vi.fn();
    const { result: view, rerender } = renderReadyFallback(setError);
    await waitFor(() => expect(view.current).toBe(result));
    rerender({ data: { ...emptyData, players: [] } });
    expect(view.current).toEqual({});
    const next = { "0001": { rating: 1590, deviation: 330, volatility: 0.06 } };
    await act(async () => { nextCalculation.resolve(next); });
    expect(view.current).toBe(next);
    expect(setError).not.toHaveBeenCalled();
  });

  it("大会データを切り替えた次の計算が失敗しても、古い暫定レートは表示しない", async () => {
    calculate.mockResolvedValueOnce(result).mockRejectedValueOnce(new Error("再計算エラー"));
    const setError = vi.fn();
    const { result: view, rerender } = renderReadyFallback(setError);
    await waitFor(() => expect(view.current).toBe(result));
    rerender({ data: { ...emptyData, tournaments: [] } });
    await waitFor(() => expect(setError).toHaveBeenCalledWith("再計算エラー"));
    expect(view.current).toEqual({});
  });

  it("現在のレート計算が失敗したらエラーを表示する", async () => {
    calculate.mockRejectedValue(new Error("計算できません"));
    const setError = vi.fn();
    renderHook(() => useWorkspaceRatingFallback(emptyData, "ready", setError));
    await waitFor(() => expect(setError).toHaveBeenCalledWith("計算できません"));
  });
});
