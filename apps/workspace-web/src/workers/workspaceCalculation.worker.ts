import { buildPublicationAssets } from "@shared/publication-assets";
import { buildPublicStatisticsData, buildStatisticsFromInputs, buildBrowserStatistics, recalculateRatings } from "@core/index";
import { recalculateWorkspaceData } from "@workspace/features/rating/ratingWorkspace";
import type {
  WorkspaceCalculationRequest,
  WorkspaceCalculationResponse,
} from "./workspaceCalculationTypes";

/**
 * 管理画面の計算専用Workerです。
 * ReactやFirebaseを操作せず、受け取ったデータを計算して結果だけを返します。
 */
self.onmessage = async (event: MessageEvent<WorkspaceCalculationRequest>): Promise<void> => {
  const request = event.data;
  let response: WorkspaceCalculationResponse;

  try {
    if (request.type === "build-publication-assets") {
      response = { type: "publication-assets-built", data: await buildPublicationAssets(request.data) };
    } else if (request.type === "recalculate-workspace") {
      response = {
        type: "workspace-recalculated",
        data: recalculateWorkspaceData(request.data),
      };
    } else if (request.type === "build-browser-statistics") {
      response = { type: "browser-statistics-built", data: buildBrowserStatistics(request.data) };
    } else if (request.type === "generate-statistics-from-inputs") {
      response = { type: "statistics-generated", data: buildStatisticsFromInputs(request.data) };
    } else if (request.type === "generate-statistics") {
      response = {
        type: "statistics-generated",
        data: buildPublicStatisticsData(
          request.tournaments,
          request.parts,
          request.settings,
          request["generated-at"],
        ),
      };
    } else {
      response = {
        type: "rating-fallback-calculated",
        "current-states": recalculateRatings(
          request.players,
          request.tournaments,
        )["current-states"],
      };
    }
  } catch (error) {
    response = {
      type: "calculation-error",
      message: error instanceof Error
        ? error.message
        : "管理画面の計算を完了できませんでした。",
    };
  }

  self.postMessage(response);
};
