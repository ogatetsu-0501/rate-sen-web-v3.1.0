import type { PartsData, StatisticsTopNSettings } from "@shared/types";
import type { StatisticsDraftState } from "@workspace/features/statistics/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";

// 統計画面と自動公開で同じ初期設定を使います。
export const DEFAULT_STATISTICS_SETTINGS: StatisticsTopNSettings = { tournament: 10, month: 10, cumulative: 10 };

const STATISTICS_DRAFT_KEY = "rate-sen-statistics-draft-v1";

export function statisticsSourceKey(
  tournaments: TournamentBundle[],
  partsData: PartsData,
): string {
  const finalized = tournaments
    .filter((bundle) => !!bundle.tournament["finalized-at"])
    .map((bundle) => [
      bundle.tournament["tournament-id"],
      bundle.tournament.revision,
      bundle.tournament["updated-at"],
    ].join(":"))
    .sort();
  return [partsData["updated-at"], ...finalized].join("|");
}

export function loadStatisticsDraft(): StatisticsDraftState | null {
  try {
    const serialized = localStorage.getItem(STATISTICS_DRAFT_KEY);
    if (!serialized) {
      return null;
    }
    const parsed = JSON.parse(serialized) as Partial<StatisticsDraftState>;
    return typeof parsed["source-key"] === "string" && parsed.data
      ? parsed as StatisticsDraftState
      : null;
  } catch {
    return null;
  }
}

export function saveStatisticsDraft(draft: StatisticsDraftState): void {
  localStorage.setItem(STATISTICS_DRAFT_KEY, JSON.stringify(draft));
}
