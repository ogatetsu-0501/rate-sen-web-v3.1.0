import type { PartsData, PublicStatisticsData } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";

export interface StatisticsDraftState {
  "source-key": string;
  data: PublicStatisticsData;
}

export interface WorkspaceStatisticsDraftOptions {
  tournaments: TournamentBundle[];
  partsData: PartsData | null;
  captureCurrentCalculation: () => () => boolean;
  assertCanManageGlobal: () => void;
  setIsBusy: (value: boolean) => void;
  setError: (message: string) => void;
  setStatus: (message: string) => void;
}
