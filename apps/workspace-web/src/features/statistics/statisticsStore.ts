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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** 端末キャッシュのトップレベルを検証します。各集計行の検証は対象外です。 */
function hasStatisticsDraftEnvelope(value: unknown): boolean {
  if (!isRecord(value) || typeof value["source-key"] !== "string" || !isRecord(value.data)) return false;
  const { data } = value;
  const { settings } = data;
  return data.version === 1 && typeof data["generated-at"] === "string"
    && isRecord(settings)
    && ["tournament", "month", "cumulative"].every(key => typeof settings[key] === "number" && Number.isFinite(settings[key]))
    && Array.isArray(data.tournaments) && Array.isArray(data.months)
    && (data.cumulative === null || isRecord(data.cumulative));
}

export function loadStatisticsDraft(): StatisticsDraftState | null {
  try {
    const serialized = localStorage.getItem(STATISTICS_DRAFT_KEY);
    if (!serialized) {
      return null;
    }
    const parsed: unknown = JSON.parse(serialized);
    return hasStatisticsDraftEnvelope(parsed) ? parsed as StatisticsDraftState : null;
  } catch {
    return null;
  }
}

export function saveStatisticsDraft(draft: StatisticsDraftState): void {
  localStorage.setItem(STATISTICS_DRAFT_KEY, JSON.stringify(draft));
}
