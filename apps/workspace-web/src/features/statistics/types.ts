import type { PublicStatisticsData } from "@shared/types";

export interface StatisticsDraftState {
  "source-key": string;
  data: PublicStatisticsData;
}
