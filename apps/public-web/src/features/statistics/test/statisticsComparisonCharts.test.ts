import { expect, it } from "vitest";
import { scoreComparisonChart, winRateComparisonChart } from "../statisticsComparisonCharts";
import type { StatisticsComparisonSummary } from "../types";

const own: StatisticsComparisonSummary = {
  matches: 3, wins: 2, losses: 1, winRate: 66.7,
  averagePointsFor: 3.7, averagePointsAgainst: 2.3, averagePointDifference: 1.4,
};
const reference: StatisticsComparisonSummary = {
  matches: 0, wins: 0, losses: 0, winRate: 0,
  averagePointsFor: 0, averagePointsAgainst: 0, averagePointDifference: 0,
};
const all: StatisticsComparisonSummary = {
  matches: 5, wins: 2, losses: 3, winRate: 40,
  averagePointsFor: 2.4, averagePointsAgainst: 3.5, averagePointDifference: -1.1,
};

it("勝率グラフは本人・指定範囲・全体を同じ順に並べて0〜100%を使う", () => {
  const chart = winRateComparisonChart(own, reference, all, "指定範囲");
  expect(chart.data.labels).toEqual(["自分", "指定範囲", "全体"]);
  expect(chart.data.datasets).toMatchObject([{ label: "勝率", data: [66.7, 0, 40] }]);
  expect(chart.options).toMatchObject({ scales: { y: { beginAtZero: true, max: 100 } } });
});

it("平均得失点のグラフは未集計の0と負の得失点差を区別する", () => {
  const chart = scoreComparisonChart(own, reference, all, "指定範囲");
  expect(chart.data.labels).toEqual(["自分", "指定範囲", "全体"]);
  expect(chart.data.datasets.map(({ label, data }) => ({ label, data }))).toEqual([
    { label: "平均得点", data: [3.7, 0, 2.4] },
    { label: "平均失点", data: [2.3, 0, 3.5] },
    { label: "平均得失点差", data: [1.4, 0, -1.1] },
  ]);
});
