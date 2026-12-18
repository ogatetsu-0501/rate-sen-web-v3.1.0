import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { loadBattleAnalysisBatches } from "../battleAnalysisStore";
import type { BattleAnalysisBatch } from "../types";
import { useBattleAnalysisBatches } from "../useBattleAnalysisBatches";

vi.mock("../battleAnalysisStore", () => ({ loadBattleAnalysisBatches: vi.fn() }));

function pendingList() {
  let resolve!: (value: BattleAnalysisBatch[]) => void;
  const promise = new Promise<BattleAnalysisBatch[]>(done => { resolve = done; });
  return { resolve, promise };
}

function sample(id: string): BattleAnalysisBatch {
  return {
    version: 1, "batch-id": id, "owner-id": "fixture", "created-at": "",
    "left-bey": { parts: [] }, "right-bey": { parts: [] }, events: [],
  };
}

it("未ログインでは一覧を取らず、切替前の応答は次の一覧を上書きしない", async () => {
  const first = pendingList(), next = pendingList();
  const load = vi.mocked(loadBattleAnalysisBatches)
    .mockReturnValueOnce(first.promise).mockReturnValueOnce(next.promise);
  load.mockClear();
  const { result, rerender } = renderHook(({ uid }: { uid?: string }) => useBattleAnalysisBatches(uid),
    { initialProps: {} });
  expect(load).not.toHaveBeenCalled();
  expect(result.current.loadState.status).toBe("ready");

  rerender({ uid: "fixture-first" });
  rerender({ uid: "fixture-next" });
  expect(load).toHaveBeenCalledTimes(2);
  expect(result.current.loadState.status).toBe("loading");
  await act(async () => next.resolve([sample("current")]));
  await act(async () => first.resolve([sample("stale")]));
  expect(result.current.batches.map(batch => batch["batch-id"])).toEqual(["current"]);
  expect(result.current.loadState.status).toBe("ready");
});

it("同じ利用者の再描画と送信結果の反映では一覧を再取得せず、明示再試行で1回だけ取得する", async () => {
  // 一覧サービスの呼び出し回数を検証する。実際のHTTP通信数ではない。
  const initial = pendingList();
  const retry = pendingList();
  const load = vi.mocked(loadBattleAnalysisBatches).mockReset()
    .mockReturnValueOnce(initial.promise).mockReturnValueOnce(retry.promise);
  const saved = sample("saved");
  const { result, rerender } = renderHook(
    ({ uid }) => useBattleAnalysisBatches(uid), { initialProps: { uid: "fixture" } },
  );
  expect(load).toHaveBeenCalledTimes(1);
  await act(async () => initial.resolve([]));
  expect(result.current.loadState.status).toBe("ready");

  rerender({ uid: "fixture" });
  expect(load).toHaveBeenCalledTimes(1);
  act(() => result.current.rememberSubmittedBatch(saved));
  expect(result.current.batches).toEqual([saved]);
  expect(load).toHaveBeenCalledTimes(1);

  act(() => result.current.retryLoad());
  expect(load).toHaveBeenCalledTimes(2);
  expect(result.current.loadState.status).toBe("loading");
  await act(async () => retry.resolve([saved]));
  expect(result.current.loadState.status).toBe("ready");
  expect(result.current.batches).toEqual([saved]);
  expect(load).toHaveBeenCalledTimes(2);
});
