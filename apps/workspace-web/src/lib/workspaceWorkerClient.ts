import type {
  PartsData,
  PlayerRecord,
  PublicStatisticsData,
  RatingState,
  StatisticsTopNSettings,
  BuildStatisticsFromInputsRequest,
  BuildBrowserStatisticsRequest,
  BrowserStatisticsResult,
} from "@shared/types";
import type { PublicationAssetsInput, PublicationAssetsResult } from "@shared/publication-assets";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";
import type {
  WorkspaceCalculationRequest,
  WorkspaceCalculationResponse,
} from "@workspace/workers/workspaceCalculationTypes";

/**
 * Workerを利用できない場合だけ、必要な計算コードを動的に読み込みます。
 * 通常の管理画面バンドルへ重い計算関数を含めないための構成です。
 */
async function calculateWithoutWorker(
  request: WorkspaceCalculationRequest,
): Promise<WorkspaceCalculationResponse> {
  if (request.type === "build-publication-assets") {
    const { buildPublicationAssets } = await import("@shared/publication-assets");
    return { type: "publication-assets-built", data: await buildPublicationAssets(request.data) };
  }
  if (request.type === "recalculate-workspace") {
    const { recalculateWorkspaceData } = await import("@workspace/features/rating/ratingWorkspace");
    return { type: "workspace-recalculated", data: recalculateWorkspaceData(request.data) };
  }
  if (request.type === "build-browser-statistics") {
    const { buildBrowserStatistics } = await import("@core/statistics");
    return { type: "browser-statistics-built", data: buildBrowserStatistics(request.data) };
  }
  if (request.type === "generate-statistics-from-inputs") {
    const { buildStatisticsFromInputs } = await import("@core/statistics");
    return { type: "statistics-generated", data: buildStatisticsFromInputs(request.data) };
  }
  if (request.type === "generate-statistics") {
    const { buildPublicStatisticsData } = await import("@core/statistics");
    return {
      type: "statistics-generated",
      data: buildPublicStatisticsData(
        request.tournaments,
        request.parts,
        request.settings,
        request["generated-at"],
      ),
    };
  }
  const { recalculateRatings } = await import("@core/rating");
  return {
    type: "rating-fallback-calculated",
    "current-states": recalculateRatings(request.players, request.tournaments)["current-states"],
  };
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
    return Promise.reject(new Error("計算が中断されました。"));
  }
  if (typeof Worker === "undefined") {
    return calculateWithoutWorker(request);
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
    const onAbort = () => finish(new Error("計算が中断されました。"));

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
      if (response.type === "calculation-error") {
        finish(new Error(response.message));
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
  const result = await executeWorkspaceWorker({ type: "recalculate-workspace", data });
  if (result.type !== "workspace-recalculated") {
    throw new Error("レート計算の応答形式が不正です。");
  }
  return result.data;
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


/** 保存済み大会別入力から、従来と同じ統計をバックグラウンドで構築します。 */
export async function generateStatisticsFromInputsInWorker(data: BuildStatisticsFromInputsRequest): Promise<PublicStatisticsData> {
  const result = await executeWorkspaceWorker({ type: "generate-statistics-from-inputs", data });
  if (result.type !== "statistics-generated") throw new Error("統計計算の応答形式が不正です。");
  return result.data;
}


/** 大会別入力の抽出・公開統計の生成を同じ端末Workerで行います。 */
export async function buildBrowserStatisticsInWorker(data: BuildBrowserStatisticsRequest): Promise<BrowserStatisticsResult> {
  const result = await executeWorkspaceWorker({ type: "build-browser-statistics", data });
  if (result.type !== "browser-statistics-built") throw new Error("統計計算の応答形式が不正です。");
  return result.data;
}
