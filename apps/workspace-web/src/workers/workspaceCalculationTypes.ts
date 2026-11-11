import type {
  PartsData,
  PlayerRecord,
  PublicStatisticsData,
  RatingState,
  StatisticsTopNSettings,
} from "@shared/types";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";

/** UIと管理Workerの間でやり取りする計算指示です。 */
export type WorkspaceCalculationRequest =
  | {
    type: "recalculate-workspace";
    data: WorkspaceData;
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
  | {
    type: "workspace-recalculated";
    data: WorkspaceData;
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
