import { afterEach, describe, expect, it, vi } from "vitest";
import type { PartsData } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import { recalculateWorkspaceData } from "@workspace/features/rating/ratingWorkspace";
import {
  buildPublicationAssetsInWorker,
  calculateRatingFallbackInWorker,
  generateStatisticsInWorker,
  generateStatisticsFromInputsInWorker,
  recalculateWorkspaceInWorker,
} from "../workspaceWorkerClient";

const emptyWorkspace: WorkspaceData = {
  players: [],
  tournaments: [],
  notices: [],
  "rating-state": null,
};

const emptyParts: PartsData = {
  version: 1,
  "updated-at": "",
  categories: [],
  parts: [],
};

/** プロトコルを確認するためのWorkerモックです。 */
class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  messages: unknown[] = [];
  terminated = false;

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(message: unknown): void {
    this.messages.push(message);
  }

  reply(message: unknown): void {
    this.onmessage?.({ data: message } as MessageEvent);
  }

  terminate(): void {
    this.terminated = true;
  }
}

describe("workspaceWorkerClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeWorker.instances = [];
  });

  it("Worker非対応環境でも既存のレーティング計算と同じ結果になる", async () => {
    vi.stubGlobal("Worker", undefined);
    const actual = await recalculateWorkspaceInWorker(emptyWorkspace);
    const expected = recalculateWorkspaceData(emptyWorkspace);
    expect(actual.tournaments).toEqual(expected.tournaments);
    expect(actual["rating-state"]?.players).toEqual(expected["rating-state"]?.players);
  });

  it("公開JSON生成をWorkerへ依頼し、結果受信後に終了する", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const data: Parameters<typeof buildPublicationAssetsInWorker>[0] = {
      tournaments: [], files: { "/data/notices.json": "{}" },
      keyDocument: { "active-key-id": "test", keys: {}, "updated-at": "" },
    };
    const promise = buildPublicationAssetsInWorker(data);
    const worker = FakeWorker.instances[0];
    expect(worker.messages[0]).toEqual({ type: "build-publication-assets", data });
    const result = { files: data.files, manifest: {}, contents: new Map<string, string>() };
    worker.reply({ type: "publication-assets-built", data: result });
    expect(await promise).toEqual(result);
    expect(worker.terminated).toBe(true);
  });

  it("統計計算をWorkerへ依頼し、返答後にWorkerを終了する", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const promise = generateStatisticsInWorker([], emptyParts, {
      tournament: 3,
      month: 3,
      cumulative: 3,
    }, "2026-11-11");
    const worker = FakeWorker.instances[0];
    expect(worker.messages[0]).toMatchObject({
      type: "generate-statistics",
      "generated-at": "2026-11-11",
    });

    const expected = { version: 1 } as Awaited<typeof promise>;
    worker.reply({ type: "statistics-generated", data: expected });
    expect(await promise).toEqual(expected);
    expect(worker.terminated).toBe(true);
  });

  it("Worker側が計算エラーを返した場合に失敗を通知し、Workerを終了する", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const promise = recalculateWorkspaceInWorker(emptyWorkspace);
    const worker = FakeWorker.instances[0];
    worker.reply({ type: "calculation-error", message: "不正な大会データ" });
    await expect(promise).rejects.toThrow("不正な大会データ");
    expect(worker.terminated).toBe(true);
  });

  it("画面変更で不要になった暫定レート計算を中止できる", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const abortController = new AbortController();
    const promise = calculateRatingFallbackInWorker([], [], abortController.signal);
    const worker = FakeWorker.instances[0];
    abortController.abort();
    await expect(promise).rejects.toThrow("中断");
    expect(worker.terminated).toBe(true);
  });
});


it("軽量統計入力をWorker非対応環境でも集計できる", async () => {
  vi.stubGlobal("Worker", undefined);
  try {
    const result = await generateStatisticsFromInputsInWorker({ inputs: [], parts: emptyParts, generatedAt: "2026-11-26" });
    expect(result).toEqual(await generateStatisticsInWorker([], emptyParts, { tournament: 10, month: 10, cumulative: 10 }, "2026-11-26"));
  } finally {
    vi.unstubAllGlobals();
  }
});
