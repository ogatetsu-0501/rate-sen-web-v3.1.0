import { useMemo } from "react";
import type { ChartConfiguration } from "chart.js";
import { ChartJsCanvas } from "@public/components/ChartJsCanvas";
import type {
  PersonalMatchSummary,
  PersonalOverview,
  PersonalRatingHistoryRow,
} from "../types";
import "./personal-dashboard.css";

interface PersonalSummaryDashboardProps {
  playerName: string;
  overview: PersonalOverview;
  matchSummary: PersonalMatchSummary;
  ratingHistory: PersonalRatingHistoryRow[];
  rankingCount: number;
}

function ratingChangeText(value: number): string {
  if (value > 0) {
    return `+${value}`;
  }
  if (value < 0) {
    return `${value}`;
  }
  return "±0";
}

function signedNumber(value: number): string {
  return value > 0 ? `+${value}` : `${value}`;
}

function topPercent(rank: number, total: number): string {
  if (!total) {
    return "—";
  }
  return `上位 ${Math.round((rank / total) * 1000) / 10}%`;
}

function ratingHistoryChart(rows: PersonalRatingHistoryRow[]): ChartConfiguration<"line"> {
  const ordered = [...rows].reverse();
  return {
    type: "line",
    data: {
      labels: ordered.map((row) => row.heldOn),
      datasets: [{
        label: "大会後レート",
        data: ordered.map((row) => row.rating),
        tension: 0.25,
      }],
    },
    options: {
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: false } },
    },
  };
}

export function PersonalSummaryDashboard({
  playerName,
  overview,
  matchSummary,
  ratingHistory,
  rankingCount,
}: PersonalSummaryDashboardProps) {
  const chart = useMemo(() => ratingHistoryChart(ratingHistory), [ratingHistory]);
  const standing = overview.standing;

  return (
    <section className="personal-summary-dashboard" aria-labelledby="personal-dashboard-title">
      <article className="data-panel personal-profile-panel">
        <div className="personal-profile-panel__identity">
          <span>PLAYER DASHBOARD</span>
          <h2 id="personal-dashboard-title">{playerName}</h2>
          <small>現在地と直近の成績をまとめています。</small>
        </div>
        <dl className="personal-profile-panel__metrics">
          <div>
            <dt>現在レート</dt>
            <dd>{standing?.rating ?? "—"}</dd>
            {standing && (
              <small className={standing["rating-change"] > 0 ? "personal-value--up" : standing["rating-change"] < 0 ? "personal-value--down" : ""}>
                前回比 {ratingChangeText(standing["rating-change"])}
              </small>
            )}
          </div>
          <div>
            <dt>全体順位</dt>
            <dd>{standing ? `${standing.rank} / ${rankingCount}` : "—"}</dd>
            <small>{standing ? topPercent(standing.rank, rankingCount) : "レート対象外"}</small>
          </div>
          <div><dt>自己最高レート</dt><dd>{overview["peak-rating"] ?? "—"}</dd></div>
          <div><dt>参加大会</dt><dd>{overview["tournament-count"]}回</dd></div>
        </dl>
      </article>

      <div className="personal-stat-grid personal-stat-grid--expanded">
        <article className="data-panel stat-card"><span>通算試合</span><strong>{matchSummary.matches}</strong><small>{matchSummary.wins}勝 {matchSummary.losses}敗</small></article>
        <article className="data-panel stat-card"><span>通算勝率</span><strong>{matchSummary["win-rate"]}%</strong><small>{matchSummary.wins} / {matchSummary.matches}</small></article>
        <article className="data-panel stat-card"><span>直近10試合</span><strong>{matchSummary.recent["win-rate"]}%</strong><small>{matchSummary.recent.wins}勝 {matchSummary.recent.losses}敗</small></article>
        <article className="data-panel stat-card"><span>予選勝率</span><strong>{matchSummary.qualifying["win-rate"]}%</strong><small>{matchSummary.qualifying.wins}勝 {matchSummary.qualifying.losses}敗</small></article>
        <article className="data-panel stat-card"><span>決勝勝率</span><strong>{matchSummary.final["win-rate"]}%</strong><small>{matchSummary.final.wins}勝 {matchSummary.final.losses}敗</small></article>
        <article className="data-panel stat-card"><span>得失点差</span><strong>{signedNumber(matchSummary["point-difference"])}</strong><small>{matchSummary["points-for"]} - {matchSummary["points-against"]}</small></article>
      </div>

      <article className="data-panel personal-rating-chart-card">
        <header>
          <div><small>RATING HISTORY</small><h3>レート推移</h3></div>
          <a href="#statistics">全体・同レート帯と比較する →</a>
        </header>
        {ratingHistory.length
          ? <ChartJsCanvas ariaLabel="本人のレート推移" config={chart} height={300} />
          : <p className="empty-state">レート履歴はまだありません。</p>}
      </article>
    </section>
  );
}
