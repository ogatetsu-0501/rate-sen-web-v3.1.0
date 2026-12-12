import { currentTimestamp } from "@shared/date";
import type { PartsData, StatisticsTopNSettings } from "@shared/types";
import { generateStatisticsInWorker } from "@workspace/lib/workspaceWorkerClient";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { saveStatisticsDraft, statisticsSourceKey } from "./statisticsStore";
import type { StatisticsDraftState } from "./types";

/** 画面から渡した同じ大会・パーツの組で計算し、成功した結果だけ下書きに保存します。 */
export async function generateWorkspaceStatisticsDraft(
  tournaments: TournamentBundle[], parts: PartsData, settings: StatisticsTopNSettings,
): Promise<StatisticsDraftState> {
  const sourceKey = statisticsSourceKey(tournaments, parts);
  const data = await generateStatisticsInWorker(tournaments, parts, settings, currentTimestamp());
  const draft = { "source-key": sourceKey, data };
  saveStatisticsDraft(draft);
  return draft;
}
