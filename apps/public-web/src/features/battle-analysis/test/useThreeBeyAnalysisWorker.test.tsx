import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PartsData } from "@shared/types";
import type {
  ThreeBeyDecks,
  ThreeBeyStrategyComparison,
} from "../types";
import { packThreeBeyRows, type ThreeBeyDisplayAnalysis } from "../threeBeyRowTransfer";
import { useThreeBeyAnalysisWorker } from "../useThreeBeyAnalysisWorker";

/** テスト用のWorkerは計算せず、送受信と終了処理だけを模擬します。 */
class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  messages: unknown[] = [];
  terminated = false;

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(data: unknown): void {
    this.messages.push(data);
  }

  terminate(): void {
    this.terminated = true;
  }

  respond(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }
}

const parts: PartsData = {
  version: 1,
  "updated-at": "",
  categories: [],
  parts: [],
};
const batches: [] = [];
const decks: ThreeBeyDecks = {
  own: Array.from({ length: 3 }, () => ({ parts: [] })),
  opponent: Array.from({ length: 3 }, () => ({ parts: [] })),
};
const analysis: ThreeBeyDisplayAnalysis = {
  matchups: [],
  "missing-pair-count": 0,
  "own-rankings": [],
  "all-rows": packThreeBeyRows([]),
};
const comparison: ThreeBeyStrategyComparison = {
  equilibrium: {
    "own-probabilities": [1],
    "opponent-probabilities": [0.7, 0.3],
    "own-win-rate": 50,
    "exploitability-points": 0,
  },
  "own-nash-orders": [{ order: [0], probability: 1 }],
  "opponent-nash-orders": [
    { order: [0], probability: 0.7 },
    { order: [1], probability: 0.3 },
  ],
  "own-nash-vs-random": { "own-win-rate": 50 },
  "random-vs-opponent-nash": { "own-win-rate": 50 },
  "own-best-response-vs-opponent-top": {
    "opponent-count": 1,
    "own-order": [0],
    "own-win-rate": 60,
  },
};

describe("useThreeBeyAnalysisWorker", () => {
  beforeEach(() => {
    FakeWorker.instances = [];
    vi.stubGlobal("Worker", FakeWorker);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("画面描画中に計算せずWorkerへ依頼し、応答を受け取る", async () => {
    const { result, unmount } = renderHook(() => {
      return useThreeBeyAnalysisWorker(decks, parts, batches, 4, true, 1);
    });
    const worker = FakeWorker.instances[0];
    expect(worker).toBeDefined();
    expect(worker.messages[0]).toMatchObject({
      type: "calculate",
      "target-points": 4,
    });
    expect(result.current["is-calculating"]).toBe(true);

    act(() => worker.respond({ type: "calculated", analysis, comparison }));
    await waitFor(() => expect(result.current.analysis).toEqual(analysis));
    expect(result.current.comparison).toEqual(comparison);
    expect(result.current["is-calculating"]).toBe(false);

    unmount();
    expect(worker.terminated).toBe(true);
  });

  it("ベイ構成変更で古いWorkerを終了し、古い応答を採用しない", () => {
    const { result, rerender } = renderHook(
      ({ currentDecks }) => useThreeBeyAnalysisWorker(currentDecks, parts, batches, 4, true, 1),
      { initialProps: { currentDecks: decks } },
    );
    const older = FakeWorker.instances[0];
    rerender({
      currentDecks: {
        own: [{ parts: ["changed"] }, { parts: [] }, { parts: [] }],
        opponent: decks.opponent,
      },
    });
    expect(older.terminated).toBe(true);
    expect(FakeWorker.instances).toHaveLength(2);
    act(() => older.respond({ type: "calculated", analysis, comparison }));
    expect(result.current.analysis).toBeNull();
  });

  it("上位mを切り替えた際に古い採用結果が後から届いても無視する", async () => {
    const { result, rerender } = renderHook(
      ({ count }) => useThreeBeyAnalysisWorker(decks, parts, batches, 4, true, count),
      { initialProps: { count: 1 } },
    );
    const worker = FakeWorker.instances[0];
    act(() => worker.respond({ type: "calculated", analysis, comparison }));
    await waitFor(() => expect(result.current.basis).toEqual(comparison));

    rerender({ count: 2 });
    const message = worker.messages.at(-1) as { "request-id": number; type: string };
    expect(message.type).toBe("change-top-count");
    rerender({ count: 1 });
    act(() => worker.respond({
      type: "top-count-changed",
      "request-id": message["request-id"],
      comparison: null,
    }));
    expect(result.current.comparison).toEqual(comparison);
  });

  it("構成変更直後は新しい計算結果が届くまで上位mを要求しない", () => {
    const { rerender } = renderHook(
      ({ currentDecks, count }) => useThreeBeyAnalysisWorker(currentDecks, parts, batches, 4, true, count),
      { initialProps: { currentDecks: decks, count: 1 } },
    );
    act(() => FakeWorker.instances[0].respond({ type: "calculated", analysis, comparison }));
    rerender({ currentDecks: { ...decks }, count: 2 });
    const next = FakeWorker.instances[1];
    expect(next.messages).toMatchObject([{ type: "calculate" }]);
    act(() => next.respond({ type: "calculated", analysis, comparison }));
    expect(next.messages).toMatchObject([
      { type: "calculate" },
      { type: "change-top-count", count: 2 },
    ]);
  });

  it("整数でないmに変えたら直前の未着結果を採用しない", () => {
    const { result, rerender } = renderHook(
      ({ count }) => useThreeBeyAnalysisWorker(decks, parts, batches, 4, true, count),
      { initialProps: { count: 2 } },
    );
    const worker = FakeWorker.instances[0];
    act(() => worker.respond({ type: "calculated", analysis, comparison }));
    const message = worker.messages.at(-1) as { "request-id": number; type: string };
    expect(message.type).toBe("change-top-count");
    rerender({ count: 1.5 });
    act(() => worker.respond({
      type: "top-count-changed",
      "request-id": message["request-id"],
      comparison,
    }));
    expect(result.current.comparison).toBeNull();
    expect(worker.messages).toHaveLength(2);
  });

  it("Workerが起動できなくても画面を残し、構成を変えれば再試行できる", () => {
    class UnavailableWorker {
      constructor() { throw new Error("synthetic startup failure"); }
    }
    vi.stubGlobal("Worker", UnavailableWorker);
    const { result, rerender } = renderHook(
      ({ points }) => useThreeBeyAnalysisWorker(decks, parts, batches, points, true, 1),
      { initialProps: { points: 4 } },
    );
    expect(result.current.error).toContain("再試行");
    expect(result.current["is-calculating"]).toBe(false);
    vi.stubGlobal("Worker", FakeWorker);
    rerender({ points: 5 });
    expect(FakeWorker.instances[0].messages).toMatchObject([{ type: "calculate", "target-points": 5 }]);
    expect(result.current.error).toBe("");
    expect(result.current["is-calculating"]).toBe(true);
  });

  it("初回の送信に失敗したWorkerを止め、遅れて来た応答を無視する", () => {
    class UnavailableWorker extends FakeWorker {
      postMessage(): void { throw new Error("synthetic send failure"); }
    }
    vi.stubGlobal("Worker", UnavailableWorker);
    const { result } = renderHook(() => useThreeBeyAnalysisWorker(decks, parts, batches, 4, true, 1));
    const worker = FakeWorker.instances[0];
    expect(worker.terminated).toBe(true);
    act(() => worker.respond({ type: "calculated", analysis, comparison }));
    expect(result.current.analysis).toBeNull();
    expect(result.current.error).toContain("再試行");
    expect(result.current["is-calculating"]).toBe(false);
  });

  it("上位mの送信に失敗した場合も止め、古い結果を残さない", () => {
    const { result, rerender } = renderHook(
      ({ count }) => useThreeBeyAnalysisWorker(decks, parts, batches, 4, true, count),
      { initialProps: { count: 1 } },
    );
    const worker = FakeWorker.instances[0];
    act(() => worker.respond({ type: "calculated", analysis, comparison }));
    vi.spyOn(worker, "postMessage").mockImplementation(() => { throw new Error("synthetic send failure"); });
    rerender({ count: 2 });
    expect(worker.terminated).toBe(true);
    expect(result.current.comparison).toBeNull();
    expect(result.current.error).toContain("再試行");
    expect(result.current["is-calculating"]).toBe(false);
  });

  it("Worker例外はユーザーへ通知する", () => {
    const { result } = renderHook(() => {
      return useThreeBeyAnalysisWorker(decks, parts, batches, 4, true, 1);
    });
    act(() => FakeWorker.instances[0].respond({
      type: "calculation-error",
      message: "計算できません",
    }));
    expect(result.current.error).toBe("計算できません");
    expect(result.current["is-calculating"]).toBe(false);
  });
});


