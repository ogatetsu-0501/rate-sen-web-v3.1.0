import type {
  PartsData,
  PlayerRecord,
  PublicStatisticsData,
  RatingState,
  StatisticsTopNSettings,
  BuildBrowserStatisticsRequest,
  BrowserStatisticsResult,
} from "@shared/types";
import type { PublicationAssetsInput, PublicationAssetsResult } from "@shared/publication-assets";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";
import type {
  WorkspaceCalculationRequest,
  WorkspaceCalculationResponse,
} from "@workspace/workers/workspaceCalculationTypes";

const CALCULATION_ABORTED = "計算が中断されました。";

function checkCalculationAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error(CALCULATION_ABORTED);
}

/**
 * Workerを利用できない場合だけ、必要な計算コードを動的に読み込みます。
 * 通常の管理画面バンドルへ重い計算関数を含めないための構成です。
 */
async function calculateWithoutWorker(
  request: WorkspaceCalculationRequest,
  signal?: AbortSignal,
): Promise<WorkspaceCalculationResponse> {
  const { calculateWorkspaceRequest } = await import("@workspace/workers/workspaceCalculations");
  // Workerなしの計算は実行中の同期処理を中断できない。開始前と返却前に確認する。
  checkCalculationAbort(signal);
  try {
    return await calculateWorkspaceRequest(request);
  } finally {
    checkCalculationAbort(signal);
  }
}

/**
 * 1つの処理に1つのWorkerを使用し、終了後に必ず破棄します。
 * これにより大会更新が連続しても、別の処理の回答を取り違えません。
 * AbortSignalを指定した場合は、不要になった計算を途中で破棄できます。
 */
function executeWorkspaceWorker(
  request: WorkspaceCalculationRequest,
  signal?: AbortSignal,
): Promise<WorkspaceCalculationResponse> {
  if (signal?.aborted) {
    return Promise.reject(new Error(CALCULATION_ABORTED));
  }
  if (typeof Worker === "undefined") {
    return calculateWithoutWorker(request, signal);
  }

  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(
        new URL("../workers/workspaceCalculation.worker.ts", import.meta.url),
        { type: "module" },
      );
    } catch (error) {
      reject(error);
      return;
    }

    let isFinished = false;
    const onAbort = () => finish(new Error(CALCULATION_ABORTED));

    function finish(error?: Error, result?: WorkspaceCalculationResponse): void {
      if (isFinished) return;
      isFinished = true;
      signal?.removeEventListener("abort", onAbort);
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
      if (error) {
        reject(error);
      } else if (result) {
        resolve(result);
      }
    }

    worker.onmessage = (event: MessageEvent<WorkspaceCalculationResponse>) => {
      const response = event.data;
      if (!response || typeof response !== "object" || typeof response.type !== "string") {
        finish(new Error("Workerの計算結果を受信できませんでした。"));
        return;
      }
      if (response.type === "calculation-error") {
        const message = typeof response.message === "string" && response.message.trim()
          ? response.message
          : "管理画面の計算を完了できませんでした。";
        finish(new Error(message));
        return;
      }
      const payload = response.type === "rating-fallback-calculated"
        ? response["current-states"] : response.data;
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        finish(new Error("Workerの計算結果を受信できませんでした。"));
        return;
      }
      finish(undefined, response);
    };
    worker.onerror = (event) => {
      finish(new Error(event.message || "Workerの計算でエラーが発生しました。"));
    };
    worker.onmessageerror = () => {
      finish(new Error("Workerの計算結果を受信できませんでした。"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) {
      onAbort();
      return;
    }
    try {
      worker.postMessage(request);
    } catch (error) {
      finish(error instanceof Error ? error : new Error("計算Workerに入力を送信できませんでした。"));
    }
  });
}

/** 確定済み大会のレートと公開用順位を、画面操作を止めずに再計算します。 */
export async function recalculateWorkspaceInWorker(
  data: WorkspaceData,
): Promise<WorkspaceData> {
  const snapshot = { ...data };
  // レート計算に使わない通知や既存レートを端末の別スレッドにコピーしません。
  const result = await executeWorkspaceWorker({
    type: "recalculate-workspace",
    data: {
      players: snapshot.players,
      tournaments: snapshot.tournaments,
      "rating-replay-prefix": snapshot["rating-replay-prefix"],
      "rating-replay-history": snapshot["rating-replay-history"],
    },
  });
  if (result.type !== "workspace-recalculated") {
    throw new Error("レート計算の応答形式が不正です。");
  }
  return { ...snapshot, ...result.data };
}

/** パーツ統計をバックグラウンドスレッドで構築します。 */
export async function generateStatisticsInWorker(
  tournaments: TournamentBundle[],
  parts: PartsData,
  settings: StatisticsTopNSettings,
  generatedAt: string,
): Promise<PublicStatisticsData> {
  const result = await executeWorkspaceWorker({
    type: "generate-statistics",
    tournaments,
    parts,
    settings,
    "generated-at": generatedAt,
  });
  if (result.type !== "statistics-generated") {
    throw new Error("統計計算の応答形式が不正です。");
  }
  return result.data;
}

/** 保存レートが未作成のときの読み込み専用計算も画面外へ移します。 */
export async function calculateRatingFallbackInWorker(
  players: PlayerRecord[],
  tournaments: TournamentBundle[],
  signal?: AbortSignal,
): Promise<Record<string, RatingState>> {
  const result = await executeWorkspaceWorker({
    type: "calculate-rating-fallback",
    players,
    tournaments,
  }, signal);
  if (result.type !== "rating-fallback-calculated") {
    throw new Error("レート計算の応答形式が不正です。");
  }
  return result["current-states"];
}

/** 公開JSONの暗号化とハッシュ生成を管理者ブラウザのWorkerで実行します。 */
export async function buildPublicationAssetsInWorker(data: PublicationAssetsInput): Promise<PublicationAssetsResult> {
  const result = await executeWorkspaceWorker({ type: "build-publication-assets", data });
  if (result.type !== "publication-assets-built") throw new Error("公開ファイル生成の応答形式が不正です。");
  return result.data;
}

/** 大会別入力の抽出・公開統計の生成を同じ端末Workerで行います。 */
export async function buildBrowserStatisticsInWorker(data: BuildBrowserStatisticsRequest): Promise<BrowserStatisticsResult> {
  const result = await executeWorkspaceWorker({ type: "build-browser-statistics", data });
  if (result.type !== "browser-statistics-built") throw new Error("統計計算の応答形式が不正です。");
  return result.data;
}
