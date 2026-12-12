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
import type { WorkspaceRatingInput, WorkspaceRatingResult } from "@workspace/features/rating/ratingWorkspace";
import type { TournamentBundle } from "@workspace/types/workspaceType";

/** UIと管理Workerの間でやり取りする計算指示です。 */
export type WorkspaceCalculationRequest =
  | { type: "build-publication-assets"; data: PublicationAssetsInput }
  | { type: "generate-statistics-from-inputs"; data: BuildStatisticsFromInputsRequest }
  | { type: "build-browser-statistics"; data: BuildBrowserStatisticsRequest }
  | {
    type: "recalculate-workspace";
    data: WorkspaceRatingInput;
  }
  | {
    type: "generate-statistics";
    tournaments: TournamentBundle[];
    parts: PartsData;
    settings: StatisticsTopNSettings;
    "generated-at": string;
  }
  | {
    type: "calculate-rating-fallback";
    players: PlayerRecord[];
    tournaments: TournamentBundle[];
  };

/** 計算が終わったら結果だけを画面側へ返します。 */
export type WorkspaceCalculationResponse =
  | { type: "publication-assets-built"; data: PublicationAssetsResult }
  | { type: "browser-statistics-built"; data: BrowserStatisticsResult }
  | {
    type: "workspace-recalculated";
    data: WorkspaceRatingResult;
  }
  | {
    type: "statistics-generated";
    data: PublicStatisticsData;
  }
  | {
    type: "rating-fallback-calculated";
    "current-states": Record<string, RatingState>;
  }
  | {
    type: "calculation-error";
    message: string;
  };
