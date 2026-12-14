import type { PublicStatisticsData, StatisticsTopNSettings } from "@shared/types";

export interface StatisticsDraftState {
  "source-key": string;
  data: PublicStatisticsData;
}

export interface StatisticsAdminViewProps {
  draft: StatisticsDraftState | null;
  currentSourceKey: string;
  isBusy: boolean;
  onGenerate: (settings: StatisticsTopNSettings) => void | Promise<void>;
}
