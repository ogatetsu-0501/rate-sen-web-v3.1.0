import type { ChartConfiguration } from "chart.js";
import { formatPercentValue } from "@shared/numberDisplay";
import type { StatisticsComparisonSummary } from "./types";

export function winRateComparisonChart(
  own: StatisticsComparisonSummary,
  reference: StatisticsComparisonSummary,
  all: StatisticsComparisonSummary,
  rangeLabel: string,
): ChartConfiguration<"bar"> {
  return {
    type: "bar",
    data: {
      labels: ["自分", rangeLabel, "全体"],
      datasets: [
        {
          label: "勝率",
          data: [own.winRate, reference.winRate, all.winRate],
          backgroundColor: ["#ff9d00", "#d8d8d2", "#656560"],
          borderColor: ["#ffb326", "#f7f7f3", "#9a9a94"],
          borderWidth: 1,
          borderRadius: 5,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: {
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

export function scoreComparisonChart(
  own: StatisticsComparisonSummary,
  reference: StatisticsComparisonSummary,
  all: StatisticsComparisonSummary,
  rangeLabel: string,
): ChartConfiguration<"bar"> {
  return {
    type: "bar",
    data: {
      labels: ["自分", rangeLabel, "全体"],
      datasets: [
        {
          label: "平均得点",
          data: [own.averagePointsFor, reference.averagePointsFor, all.averagePointsFor],
          backgroundColor: "#ff9d00",
          borderColor: "#ffb326",
          borderWidth: 1,
          borderRadius: 4,
        },
        {
          label: "平均失点",
          data: [
            own.averagePointsAgainst,
            reference.averagePointsAgainst,
            all.averagePointsAgainst,
          ],
          backgroundColor: "#d8d8d2",
          borderColor: "#f7f7f3",
          borderWidth: 1,
          borderRadius: 4,
        },
        {
          label: "平均得失点差",
          data: [
            own.averagePointDifference,
            reference.averagePointDifference,
            all.averagePointDifference,
          ],
          backgroundColor: "#656560",
          borderColor: "#9a9a94",
          borderWidth: 1,
          borderRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: {
          beginAtZero: true,
          ticks: {
            callback: (value: string | number) => Number(value).toFixed(1),
          },
        },
      },
      plugins: {
        legend: {
          position: "bottom",
          labels: { boxWidth: 12, boxHeight: 12 },
        },
        tooltip: {
          callbacks: {
            label: (context: { dataset: { label?: string }; raw: unknown }) => {
              return `${context.dataset.label ?? ""} ${Number(context.raw).toFixed(1)}`;
            },
          },
        },
      },
    },
  };
}
