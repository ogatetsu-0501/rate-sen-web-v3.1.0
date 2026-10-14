import type {
  PublicStatisticsPeriod,
  StatisticsMetricEntry,
  StatisticsPartSection,
} from "@shared/types";

export interface AdoptionOverviewRow {
  key: string;
  name: string;
  adoptionRate: number;
}

function roundRate(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

function comparableRows(section: StatisticsPartSection): StatisticsMetricEntry[] {
  if (section.key !== "lock-chip") {
    return section.rows;
  }

  // 「プラロックチップ」自体は集合カテゴリなのでランキング対象にせず、
  // 個別のロックチップ(sub-rows)を他パーツと同じ条件で比較します。
  return [
    ...section.rows.filter((row) => row.key !== "lock:plastic"),
    ...(section["sub-rows"] ?? []),
  ];
}

function overallAdoptionRate(
  period: PublicStatisticsPeriod,
  section: StatisticsPartSection,
  row: StatisticsMetricEntry,
): number | null {
  if (row["overall-adoption-rate"] !== undefined) {
    return row["overall-adoption-rate"];
  }
  if (section.key === "assist-blade" || section.key === "over-blade") {
    return null;
  }
  const denominator = period["registered-entry-count"];
  if (!denominator) {
    return 0;
  }
  return roundRate((row["adoption-count"] / denominator) * 100);
}

/**
 * 統計ページの「採用率 上位パーツ」で使う共通ランキング。
 * パーツ種類ごとの条件付き採用率ではなく、全参加枠に対する採用率で比較します。
 */
export function buildAdoptionOverviewRows(period: PublicStatisticsPeriod): AdoptionOverviewRow[] {
  return period.parts
    .flatMap((section) => comparableRows(section).map((row) => ({
      row,
      adoptionRate: overallAdoptionRate(period, section, row),
    })))
    .filter((entry): entry is { row: StatisticsMetricEntry; adoptionRate: number } => {
      return entry.adoptionRate !== null;
    })
    .map(({ row, adoptionRate }) => ({
      key: row.key,
      name: row.name,
      adoptionRate,
    }))
    .sort((left, right) => {
      return right.adoptionRate - left.adoptionRate
        || left.name.localeCompare(right.name, "ja");
    })
    .slice(0, 8);
}
