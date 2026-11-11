import { buildPublicStatisticsData, recalculateRatings } from "@core/index";
import type {
  PartsData,
  PlayerRecord,
  PublicStatisticsData,
  RatingState,
  StatisticsTopNSettings,
} from "@shared/types";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";
import { recalculateWorkspaceData } from "./ratingWorkspace";
import type {
  WorkspaceCalculationRequest,
  WorkspaceCalculationResponse,
} from "@workspace/workers/workspaceCalculationTypes";

/** Workerが使用できないテスト環境・古いブラウザでのみ使う互換経路です。 */
function calculateWithoutWorker(
  request: WorkspaceCalculationRequest,
): WorkspaceCalculationResponse {
  if (request.type === "recalculate-workspace") {
    return { type: "workspace-recalculated", data: recalculateWorkspaceData(request.data) };
  }
  if (request.type === "generate-statistics") {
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
    return Promise.resolve().then(() => calculateWithoutWorker(request));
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

    const onAbort = () => finish(new Error("計算が中断されました。"));

    function finish(error?: Error, result?: WorkspaceCalculationResponse): void {
      signal?.removeEventListener("abort", onAbort);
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
    worker.postMessage(request);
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
