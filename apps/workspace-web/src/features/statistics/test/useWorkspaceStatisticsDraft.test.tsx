import { workspaceEmptyParts } from "@workspace/test/fixtures/workspaceParts";
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PartsData, PublicStatisticsData } from "@shared/types";
import { generateWorkspaceStatisticsDraft } from "../generateWorkspaceStatisticsDraft";
import { useWorkspaceStatisticsDraft } from "../useWorkspaceStatisticsDraft";

vi.mock("../generateWorkspaceStatisticsDraft", () => ({ generateWorkspaceStatisticsDraft: vi.fn() }));
const generate = vi.mocked(generateWorkspaceStatisticsDraft);
const settings = { tournament: 1, month: 5, cumulative: 10 };
const baseParts: PartsData = workspaceEmptyParts("fixture-v1");
const draftData: PublicStatisticsData = {
  version: 1, "generated-at": "", settings, tournaments: [], months: [], cumulative: null,
};

function callbacks() {
  return {
    captureCurrentCalculation: vi.fn(() => () => true),
    assertCanManageGlobal: vi.fn(),
    setIsBusy: vi.fn(),
    setError: vi.fn(),
    setStatus: vi.fn(),
  };
}

afterEach(() => { generate.mockReset(); localStorage.removeItem("rate-sen-statistics-draft-v1"); });

it("権限判定は計算の前に呼び、拒否なら作業状態も変更しない", async () => {
  const handlers = callbacks();
  handlers.assertCanManageGlobal.mockImplementation(() => { throw new Error("合成の権限拒否"); });
  const { result } = renderHook(() => useWorkspaceStatisticsDraft({
    tournaments: [], partsData: baseParts, ...handlers,
  }));
  await expect(result.current.handleGenerateStatistics(settings)).rejects.toThrow("合成の権限拒否");
  expect(generate).not.toHaveBeenCalled();
  expect(handlers.captureCurrentCalculation).not.toHaveBeenCalled();
  expect(handlers.setIsBusy).not.toHaveBeenCalled();
  expect(result.current.statisticsDraft).toBeNull();
});

it("パーツ未取得のときは計算せず、取得後は保存を行い、再取得で元データの照合値だけ変わる", async () => {
  const handlers = callbacks();
  const { result, rerender } = renderHook(({ partsData }: { partsData: PartsData | null }) =>
    useWorkspaceStatisticsDraft({ tournaments: [], partsData, ...handlers }), { initialProps: { partsData: null } as { partsData: PartsData | null } });
  await act(async () => { await result.current.handleGenerateStatistics(settings); });
  expect(handlers.setError).toHaveBeenCalledWith("パーツマスターを読み込めていません。");
  expect(generate).not.toHaveBeenCalled();
  expect(result.current.currentStatisticsSourceKey).toBe("");

  rerender({ partsData: baseParts });
  generate.mockResolvedValueOnce({ "source-key": "fixture-v1", data: draftData });
  await act(async () => { await result.current.handleGenerateStatistics(settings); });
  expect(generate).toHaveBeenCalledExactlyOnceWith([], baseParts, settings);
  expect(result.current.statisticsDraft).toEqual({ "source-key": "fixture-v1", data: draftData });
  expect(handlers.setIsBusy.mock.calls).toEqual([[true], [false]]);
  rerender({ partsData: { ...baseParts, "updated-at": "fixture-v2" } });
  expect(result.current.currentStatisticsSourceKey).toBe("fixture-v2");
  expect(result.current.statisticsDraft?.["source-key"]).toBe("fixture-v1");
});

it("計算失敗の理由が空でも案内を表示し、端末下書きは変更しない", async () => {
  const handlers = callbacks();
  generate.mockRejectedValueOnce(new Error("　"));
  const { result } = renderHook(() => useWorkspaceStatisticsDraft({
    tournaments: [], partsData: baseParts, ...handlers,
  }));
  await act(async () => { await result.current.handleGenerateStatistics(settings); });
  expect(handlers.setError).toHaveBeenLastCalledWith("統計データを生成できませんでした。");
  expect(handlers.setIsBusy.mock.calls).toEqual([[true], [false]]);
  expect(result.current.statisticsDraft).toBeNull();
  expect(localStorage.getItem("rate-sen-statistics-draft-v1")).toBeNull();
});
