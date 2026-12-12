import { buildPublicationAssets } from "@shared/publication-assets";
import { recalculateRatings } from "@core/rating";
import { buildPublicStatisticsData, buildStatisticsFromInputs, buildBrowserStatistics } from "@core/statistics";
import { recalculateWorkspaceRating } from "@workspace/features/rating/ratingWorkspace";
import type { WorkspaceCalculationRequest, WorkspaceCalculationResponse } from "./workspaceCalculationTypes";

/** WorkerとWorker非対応端末の両方で、同じ入力から同じ結果を作る。 */
export async function calculateWorkspaceRequest(
  request: WorkspaceCalculationRequest,
): Promise<WorkspaceCalculationResponse> {
  switch (request.type) {
    case "build-publication-assets":
      return { type: "publication-assets-built", data: await buildPublicationAssets(request.data) };
    case "recalculate-workspace":
      return { type: "workspace-recalculated", data: recalculateWorkspaceRating(request.data) };
    case "build-browser-statistics":
      return { type: "browser-statistics-built", data: buildBrowserStatistics(request.data) };
    case "generate-statistics-from-inputs":
      return { type: "statistics-generated", data: buildStatisticsFromInputs(request.data) };
    case "generate-statistics":
      return {
        type: "statistics-generated",
        data: buildPublicStatisticsData(request.tournaments, request.parts, request.settings, request["generated-at"]),
      };
    case "calculate-rating-fallback":
      return {
        type: "rating-fallback-calculated",
        "current-states": recalculateRatings(request.players, request.tournaments)["current-states"],
      };
  }
}
