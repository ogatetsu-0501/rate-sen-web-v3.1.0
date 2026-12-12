import { formatPercentValue } from "@shared/numberDisplay";
import { useMemo } from "react";
import type { ChartConfiguration } from "chart.js";
import type {
  PublicStatisticsPeriod,
  StatisticsCustomGroup,
} from "@shared/types";
import { ChartJsCanvas } from "./ChartJsCanvas";
import { buildAdoptionOverviewRows } from "../adoptionOverview";

interface PublicStatisticsDashboardProps {
  period: PublicStatisticsPeriod;
  customGroup: StatisticsCustomGroup | null;
}

function adoptionChart(
  rows: ReturnType<typeof buildAdoptionOverviewRows>,
): ChartConfiguration<"bar"> {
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
            label: (context: { raw: unknown }) => `採用率 ${formatPercentValue(Number(context.raw))}`,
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
            label: (context: { raw: unknown }) => `勝率 ${formatPercentValue(Number(context.raw))}`,
          },
        },
      },
    },
  };
}

export function PublicStatisticsDashboard({
  period,
  customGroup,
}: PublicStatisticsDashboardProps) {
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
