import { useMemo } from "react";
import type { ChartConfiguration } from "chart.js";
import type {
  PublicStatisticsPeriod,
  StatisticsCustomGroup,
  StatisticsMetricEntry,
  StatisticsPartSection,
} from "@shared/types";
import { ChartJsCanvas } from "@public/components/ChartJsCanvas";

interface PublicStatisticsDashboardProps {
  period: PublicStatisticsPeriod;
  customGroup: StatisticsCustomGroup | null;
}

interface AdoptionOverviewRow {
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

export function buildAdoptionOverviewRows(period: PublicStatisticsPeriod): AdoptionOverviewRow[] {
  return period.parts
    .flatMap((section) => comparableRows(section).map((row) => ({
      row,
      adoptionRate: overallAdoptionRate(period, section, row),
    })))
    .filter((entry): entry is { row: StatisticsMetricEntry; adoptionRate: number } => entry.adoptionRate !== null)
    .map(({ row, adoptionRate }) => ({ key: row.key, name: row.name, adoptionRate }))
    .sort((left, right) => right.adoptionRate - left.adoptionRate || left.name.localeCompare(right.name, "ja"))
    .slice(0, 8);
}

function adoptionChart(rows: AdoptionOverviewRow[]): ChartConfiguration<"bar"> {
  return {
    type: "bar",
    data: {
      labels: rows.map((row) => row.name),
      datasets: [{
        label: "採用率",
        data: rows.map((row) => row.adoptionRate),
        backgroundColor: "#ff9d00",
        borderColor: "#ffb326",
        borderWidth: 1,
        borderRadius: 5,
      }],
    },
    options: {
      indexAxis: "y",
      scales: {
        x: {
          beginAtZero: true,
          max: 100,
          ticks: { callback: (value: string | number) => `${value}%` },
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (context: { raw: unknown }) => `採用率 ${Number(context.raw).toFixed(1)}%`,
          },
        },
      },
    },
  };
}

function customWinRateChart(customGroup: StatisticsCustomGroup): ChartConfiguration<"bar"> {
  const entries = customGroup.ranking
    .filter((entry) => entry["win-rate"] !== null)
    .sort((left, right) => {
      return (right["win-rate"] ?? 0) - (left["win-rate"] ?? 0)
        || right["match-count"] - left["match-count"];
    })
    .slice(0, 8);

  return {
    type: "bar",
    data: {
      labels: entries.map((entry) => entry.name),
      datasets: [{
        label: "勝率",
        data: entries.map((entry) => entry["win-rate"] ?? 0),
        backgroundColor: "#ff9d00",
        borderColor: "#ffb326",
        borderWidth: 1,
        borderRadius: 5,
      }],
    },
    options: {
      indexAxis: "y",
      scales: {
        x: {
          beginAtZero: true,
          max: 100,
          ticks: { callback: (value: string | number) => `${value}%` },
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (context: { raw: unknown }) => `勝率 ${Number(context.raw).toFixed(1)}%`,
          },
        },
      },
    },
  };
}

export function PublicStatisticsDashboard({ period, customGroup }: PublicStatisticsDashboardProps) {
  const rows = useMemo(() => buildAdoptionOverviewRows(period), [period]);
  const partChart = useMemo(() => adoptionChart(rows), [rows]);
  const customChart = useMemo(
    () => customGroup ? customWinRateChart(customGroup) : null,
    [customGroup],
  );

  return (
    <div className="statistics-dashboard-grid">
      <article className="data-panel statistics-chart-card">
        <header>
          <small>ADOPTION OVERVIEW</small>
          <h3>採用率 上位パーツ</h3>
        </header>
        {rows.length
          ? <ChartJsCanvas ariaLabel="採用率上位パーツ" config={partChart} height={340} />
          : <p className="statistics-empty">集計できるパーツがありません。</p>}
      </article>

      <article className="data-panel statistics-chart-card">
        <header>
          <small>CUSTOM WIN RATE</small>
          <h3>{customGroup?.label ?? "カスタム"} 勝率上位</h3>
        </header>
        {customGroup && customChart && customGroup.ranking.some((entry) => entry["win-rate"] !== null)
          ? <ChartJsCanvas ariaLabel={`${customGroup.label}の勝率上位`} config={customChart} height={340} />
          : <p className="statistics-empty">勝敗データのあるカスタムがありません。</p>}
      </article>
    </div>
  );
}
