import { afterEach, describe, expect, it, vi } from "vitest";
import { buildBrowserStatisticsInWorker, calculateRatingFallbackInWorker, recalculateWorkspaceInWorker } from "../workspaceWorkerClient";
import { PRELIMINARY_ROUND } from "@shared/constants";
import { calculateWorkspaceRequest } from "@workspace/workers/workspaceCalculations";
import * as calculations from "@workspace/workers/workspaceCalculations";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import type { WorkspaceCalculationRequest } from "@workspace/workers/workspaceCalculationTypes";

class WorkerFixture {
  static instances: WorkerFixture[] = [];
  static postError: Error | null = null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror = null;
  onmessageerror = null;
  terminate = vi.fn();
  postMessage = vi.fn((_request: WorkspaceCalculationRequest) => {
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

  it("レート計算に不要な項目を往復させず、Workerなしの結果と一致する", async () => {
    vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "");
    vi.useFakeTimers({ now: new Date("2026-11-01T00:00:00Z"), toFake: ["Date"] });
    const date = "2026-11-01T00:00:00.000Z";
    const players: WorkspaceData["players"] = Array.from({ length: 42 }, (_, index) => ({
      "management-id": `fixture-${index}`,
      "player-name": `合成選手${index}`,
      "is-active": true,
      "is-anonymous": false,
      "is-rating-participant": true,
      "is-login-enabled": false,
      "login-id": "",
      "firebase-uid": "",
      "created-at": date,
      "updated-at": date,
    }));
    const source: WorkspaceData = {
      players,
      tournaments: [{
        tournament: {
          "tournament-id": "fixture-tournament", "tournament-name": "合成大会", "held-on": "2026-11-01",
          "participant-ids": ["fixture-0", "fixture-1"], "preliminary-league-count": 1,
          "preliminary-match-count": 1, "finals-advance-mode": "standard",
          "preliminary-groups": { A: ["fixture-0", "fixture-1"] }, "group-janken-orders": {},
          "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": date,
          "placement-player-ids": [], "bey-entries": {}, "finalized-at": date, "created-at": date,
          "updated-at": date, revision: 1,
        },
        matches: [{
          "match-id": "fixture-match", "player-1-management-id": "fixture-0", "player-2-management-id": "fixture-1",
          "player-1-score": 4, "player-2-score": 2, "round-name": PRELIMINARY_ROUND, "group-name": "A",
          "is-forfeit": false, "match-order": 1, status: "completed", "created-at": date, "updated-at": date,
        }],
      }],
      notices: Array.from({ length: 12 }, (_, index) => ({
        "notice-id": `fixture-notice-${index}`, "published-on": "2026-11-01", title: `合成のお知らせ${index}`,
        url: "https://example.invalid/", "created-at": date, "updated-at": date,
      })),
      "rating-state": {
        version: 1, "last-tournament-id": "fixture-old", "updated-at": date,
        players: Object.fromEntries(players.map((player) => [player["management-id"], {
          rating: 1510, deviation: 200, volatility: 0.06,
        }])),
      },
      "cloudflare-preview-revision": 7,
    };
    try {
      vi.stubGlobal("Worker", WorkerFixture);
      const pending = recalculateWorkspaceInWorker(source);
      const worker = WorkerFixture.instances[0];
      const request = worker.postMessage.mock.calls[0][0];
      expect(request.type).toBe("recalculate-workspace");
      if (request.type !== "recalculate-workspace") throw new Error("unexpected fixture request");
      expect(Object.keys(request.data).sort()).toEqual([
        "players", "rating-replay-history", "rating-replay-prefix", "tournaments",
      ]);
      const response = await calculateWorkspaceRequest(structuredClone(request));
      expect(response.type).toBe("workspace-recalculated");
      if (response.type !== "workspace-recalculated") throw new Error("unexpected fixture response");
      expect(Object.keys(response.data).sort()).toEqual(["rating-replay-history", "rating-state", "tournaments"]);
      worker.onmessage?.(new MessageEvent("message", { data: structuredClone(response) }));
      const worked = await pending;
      vi.stubGlobal("Worker", undefined);
      expect(worked).toEqual(await recalculateWorkspaceInWorker(source));
      expect(worked.notices).toBe(source.notices);
      expect(worked["cloudflare-preview-revision"]).toBe(7);
      expect(source["rating-state"]?.["last-tournament-id"]).toBe("fixture-old");
      expect(worked["rating-state"]?.["last-tournament-id"]).toBe("fixture-tournament");
      expect(worked.tournaments[0].tournament["public-ratings"]).toHaveLength(42);
      expect(worked.tournaments[0].matches).toEqual(source.tournaments[0].matches);
      expect(Object.keys(worked["rating-state"]?.players ?? {})).toHaveLength(42);
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    }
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

  it("中止した計算の遅い応答を破棄し、後続の計算だけを完了できる", async () => {
    vi.stubGlobal("Worker", WorkerFixture);
    const controller = new AbortController();
    const oldResult = calculateRatingFallbackInWorker([], [], controller.signal);
    const first = WorkerFixture.instances[0];
    const queuedMessage = first.onmessage;
    expect(queuedMessage).toBeTypeOf("function");

    const newResult = calculateRatingFallbackInWorker([], []);
    const second = WorkerFixture.instances[1];
    const rejected = expect(oldResult).rejects.toThrow("計算が中断");
    controller.abort();
    queuedMessage?.(new MessageEvent("message", {
      data: { type: "rating-fallback-calculated", "current-states": {} },
    }));
    await rejected;
    expect(first.onmessage).toBeNull();
    expect(first.terminate).toHaveBeenCalledTimes(1);
    expect(second.terminate).not.toHaveBeenCalled();

    const expected = { "synthetic-player": { rating: 1500, deviation: 350, volatility: 0.06 } };
    second.onmessage?.(new MessageEvent("message", {
      data: { type: "rating-fallback-calculated", "current-states": expected },
    }));
    await expect(newResult).resolves.toEqual(expected);
    expect(second.onmessage).toBeNull();
    expect(second.terminate).toHaveBeenCalledTimes(1);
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

it.each([
  null, 0, "broken", {}, { type: "rating-fallback-calculated" },
  { type: "rating-fallback-calculated", "current-states": [] },
])("結果の容器が不正な場合も待ち続けず、Workerを一度だけ止める (%j)", async (data) => {
  vi.stubGlobal("Worker", WorkerFixture);
  const controller = new AbortController();
  const pending = calculateRatingFallbackInWorker([], [], controller.signal);
  const worker = WorkerFixture.instances[0];
  const deliver = worker.onmessage;
  const failed = expect(pending).rejects.toThrow("Workerの計算結果を受信できませんでした");
  deliver?.(new MessageEvent("message", { data }));
  await failed;
  expect(worker.onmessage).toBeNull();
  controller.abort();
  deliver?.(new MessageEvent("message", { data: { type: "rating-fallback-calculated", "current-states": {} } }));
  expect(worker.terminate).toHaveBeenCalledTimes(1);
});

it("Workerなしでも自動公開用の統計を生成する", async () => {
  vi.stubGlobal("Worker", undefined);
  const parts = { version: 1, "updated-at": "", categories: [], parts: [] };
  const generatedAt = "2026-12-18T00:00:00.000Z";
  await expect(buildBrowserStatisticsInWorker({ cached: [], bundles: [], parts, generatedAt }))
    .resolves.toEqual({
      statistics: {
        version: 1, "generated-at": generatedAt, settings: { tournament: 10, month: 10, cumulative: 10 },
        tournaments: [], months: [], cumulative: null,
      },
      "statistics-input-updates": [],
    });
});

it("自動公開用の統計計算の応答で結果が未添付なら、成功として返さない", async () => {
  vi.stubGlobal("Worker", WorkerFixture);
  const parts = { version: 1, "updated-at": "", categories: [], parts: [] };
  const pending = buildBrowserStatisticsInWorker({ cached: [], bundles: [], parts });
  const worker = WorkerFixture.instances[0];
  worker.onmessage?.(new MessageEvent("message", { data: { type: "browser-statistics-built", data: null } }));
  await expect(pending).rejects.toThrow("Workerの計算結果を受信できませんでした");
  expect(worker.terminate).toHaveBeenCalledOnce();
});

it("計算エラーの理由が空なら既定の案内を出し、正常な次の応答には影響しない", async () => {
  vi.stubGlobal("Worker", WorkerFixture);
  const first = calculateRatingFallbackInWorker([], []);
  const worker = WorkerFixture.instances[0];
  worker.onmessage?.(new MessageEvent("message", { data: { type: "calculation-error", message: " " } }));
  await expect(first).rejects.toThrow("管理画面の計算を完了できませんでした");
  expect(worker.terminate).toHaveBeenCalledOnce();

  const second = calculateRatingFallbackInWorker([], []);
  WorkerFixture.instances[1].onmessage?.(new MessageEvent("message", {
    data: { type: "rating-fallback-calculated", "current-states": {} },
  }));
  await expect(second).resolves.toEqual({});
});

it("Workerなしで計算モジュールを待つ間に中止した操作は計算を始めない", async () => {
  vi.stubGlobal("Worker", undefined);
  const controller = new AbortController();
  const calculate = vi.spyOn(calculations, "calculateWorkspaceRequest");
  try {
    const pending = calculateRatingFallbackInWorker([], [], controller.signal);
    controller.abort();
    await expect(pending).rejects.toThrow("計算が中断されました");
    expect(calculate).not.toHaveBeenCalled();
  } finally {
    calculate.mockRestore();
  }
});

it("Workerなしで既に開始した処理は、中止後の結果を画面に返さない", async () => {
  vi.stubGlobal("Worker", undefined);
  const controller = new AbortController();
  let start!: () => void;
  let complete!: () => void;
  const entered = new Promise<void>((resolve) => { start = resolve; });
  const candidate = new Promise<{ type: "rating-fallback-calculated"; "current-states": Record<string, never> }>((resolve) => {
    complete = () => resolve({ type: "rating-fallback-calculated", "current-states": {} });
  });
  const calculate = vi.spyOn(calculations, "calculateWorkspaceRequest").mockImplementationOnce(() => {
    start();
    return candidate;
  });
  try {
    const pending = calculateRatingFallbackInWorker([], [], controller.signal);
    await entered;
    controller.abort();
    complete();
    await expect(pending).rejects.toThrow("計算が中断されました");
    await expect(calculateRatingFallbackInWorker([], [])).resolves.toEqual({});
  } finally {
    calculate.mockRestore();
  }
});
