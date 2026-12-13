import { currentTimestamp } from "@shared/date";
import type { PartsData, StatisticsTopNSettings } from "@shared/types";
import { generateStatisticsInWorker } from "@workspace/lib/workspaceWorkerClient";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { statisticsSourceKey } from "./statisticsStore";
import type { StatisticsDraftState } from "./types";

/** 同じ大会・パーツの組から統計下書きを作ります。端末への保存は画面側で行います。 */
export async function generateWorkspaceStatisticsDraft(
  tournaments: TournamentBundle[], parts: PartsData, settings: StatisticsTopNSettings,
): Promise<StatisticsDraftState> {
  const sourceKey = statisticsSourceKey(tournaments, parts);
  const data = await generateStatisticsInWorker(tournaments, parts, settings, currentTimestamp());
  return { "source-key": sourceKey, data };
}
