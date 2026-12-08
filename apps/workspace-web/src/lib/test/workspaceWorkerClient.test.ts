import { afterEach, describe, expect, it, vi } from "vitest";
import { calculateRatingFallbackInWorker } from "../workspaceWorkerClient";
import type { WorkspaceCalculationResponse } from "@workspace/workers/workspaceCalculationTypes";

class WorkerFixture {
  static instances: WorkerFixture[] = [];
  static postError: Error | null = null;
  onmessage: ((event: MessageEvent<WorkspaceCalculationResponse>) => void) | null = null;
  onerror = null;
  onmessageerror = null;
  terminate = vi.fn();
  postMessage = vi.fn(() => {
    if (WorkerFixture.postError) throw WorkerFixture.postError;
  });
  constructor() { WorkerFixture.instances.push(this); }
}

afterEach(() => {
  vi.unstubAllGlobals();
  WorkerFixture.instances = [];
  WorkerFixture.postError = null;
});

describe("管理画面の端末計算Worker", () => {
  it("Worker非対応端末でも共通処理でレートを計算できる", async () => {
    vi.stubGlobal("Worker", undefined);
    await expect(calculateRatingFallbackInWorker([], [])).resolves.toEqual({});
  });

  it("既に中止ならWorkerを作らない", async () => {
    vi.stubGlobal("Worker", WorkerFixture);
    const controller = new AbortController();
    controller.abort();
    await expect(calculateRatingFallbackInWorker([], [], controller.signal)).rejects.toThrow("計算が中断");
    expect(WorkerFixture.instances).toEqual([]);
  });

  it("入力の送信に失敗したときもWorkerを解放する", async () => {
    vi.stubGlobal("Worker", WorkerFixture);
    WorkerFixture.postError = new Error("fixture clone error");
    const controller = new AbortController();
    await expect(calculateRatingFallbackInWorker([], [], controller.signal)).rejects.toThrow("fixture clone error");
    controller.abort();
    expect(WorkerFixture.instances[0].terminate).toHaveBeenCalledTimes(1);
    expect(WorkerFixture.instances[0].onmessage).toBeNull();
  });

  it("計算完了後に中止されてもWorkerを二重終了しない", async () => {
    vi.stubGlobal("Worker", WorkerFixture);
    const controller = new AbortController();
    const result = calculateRatingFallbackInWorker([], [], controller.signal);
    const worker = WorkerFixture.instances[0];
    worker.onmessage?.(new MessageEvent("message", {
      data: { type: "rating-fallback-calculated", "current-states": {} },
    }));
    await expect(result).resolves.toEqual({});
    controller.abort();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });
});
