import type { PublicStatisticsData } from "@shared/types";

/** 大会・月別は空、累計は未生成。期間ごとに異なる表示件数で設定の取り違えを検出する。 */
export function emptyStatisticsDraftData(): PublicStatisticsData {
  return {
    version: 1,
    "generated-at": "",
    settings: { tournament: 1, month: 5, cumulative: 10 },
    tournaments: [],
    months: [],
    cumulative: null,
  };
}
