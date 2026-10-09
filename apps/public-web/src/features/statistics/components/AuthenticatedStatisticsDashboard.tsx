import { useEffect, useMemo, useState } from "react";
import type { User } from "firebase/auth";
import type { ChartConfiguration } from "chart.js";
import type { PartsData, PublicTournamentIndexEntry } from "@shared/types";
import type { DerivedRankingEntry } from "@public/lib/publicData";
import { ChartJsCanvas } from "@public/components/ChartJsCanvas";
import { BEY_FEATURE_LABELS, type BeyFeatureType } from "@public/lib/beyFeatures";
import {
  FEATURE_TYPE_OPTIONS,
  buildFeatureOptions,
  buildStatisticsPerspectiveMatches,
  filterMatchesByFeature,
  filterMatchesByRatingRange,
  filterPeerMatches,
  resolveRatingRange,
  summarizeComparisonMatches,
  type RatingRangePreset,
  type StatisticsComparisonSummary,
} from "../authenticatedStatistics";
import { useAuthenticatedStatisticsData } from "../useAuthenticatedStatisticsData";

interface AuthenticatedStatisticsDashboardProps {
  user: User;
  parts: PartsData;
  ranking: DerivedRankingEntry[];
  tournaments: PublicTournamentIndexEntry[];
}

interface ComparisonCardProps {
  label: string;
  summary: StatisticsComparisonSummary;
  detail?: string;
}

const RANGE_PRESETS: Array<{ value: RatingRangePreset; label: string }> = [
  { value: "plus-minus-50", label: "±50" },
  { value: "plus-minus-100", label: "±100" },
  { value: "plus-minus-200", label: "±200" },
  { value: "custom", label: "指定" },
];

function optionalNumber(value: string): number | null {
  if (!value.trim()) {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function signedPoint(value: number): string {
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}pt`;
}

function ComparisonCard({ label, summary, detail }: ComparisonCardProps) {
  return (
    <article className="statistics-user-summary-card">
      <small>{label}</small>
      <strong>{summary.winRate.toFixed(1)}%</strong>
      <span>{summary.wins}勝 {summary.losses}敗 / {summary.matches}試合</span>
      {detail && <em>{detail}</em>}
    </article>
  );
}

function comparisonChart(
  own: StatisticsComparisonSummary,
  peer: StatisticsComparisonSummary,
  all: StatisticsComparisonSummary,
): ChartConfiguration<"bar"> {
  return {
    type: "bar",
    data: {
      labels: ["自分", "同レート帯", "全体"],
      datasets: [{
        label: "勝率",
        data: [own.winRate, peer.winRate, all.winRate],
      }],
    },
    options: {
      scales: {
        y: {
          beginAtZero: true,
          max: 100,
          ticks: { callback: (value) => `${value}%` },
        },
      },
      plugins: {
        tooltip: {
          callbacks: {
            label: (context) => `勝率 ${Number(context.raw).toFixed(1)}%`,
          },
        },
      },
    },
  };
}

export function AuthenticatedStatisticsDashboard({
  user,
  parts,
  ranking,
  tournaments,
}: AuthenticatedStatisticsDashboardProps) {
  const {
    linkedPlayers,
    selectedPlayerId,
    setSelectedPlayerId,
    tournaments: decryptedTournaments,
    isLoading,
    loadError,
  } = useAuthenticatedStatisticsData(user, tournaments);

  const [rangePreset, setRangePreset] = useState<RatingRangePreset>("plus-minus-100");
  const [customMin, setCustomMin] = useState("");
  const [customMax, setCustomMax] = useState("");
  const [featureType, setFeatureType] = useState<BeyFeatureType>("blade-ratchet-bit");
  const [featureKey, setFeatureKey] = useState("");

  const selectedPlayer = linkedPlayers.find((player) => {
    return player["management-id"] === selectedPlayerId;
  }) ?? null;
  const rankingEntry = ranking.find((entry) => entry["player-id"] === selectedPlayerId) ?? null;
  const currentRating = rankingEntry?.rating ?? null;
  const range = useMemo(
    () => resolveRatingRange(
      rangePreset,
      currentRating,
      optionalNumber(customMin),
      optionalNumber(customMax),
    ),
    [currentRating, customMax, customMin, rangePreset],
  );

  const allMatches = useMemo(
    () => buildStatisticsPerspectiveMatches(decryptedTournaments),
    [decryptedTournaments],
  );
  const ownMatches = useMemo(
    () => filterMatchesByRatingRange(
      allMatches.filter((match) => match.actorId === selectedPlayerId),
      range,
    ),
    [allMatches, range, selectedPlayerId],
  );
  const peerMatches = useMemo(
    () => filterPeerMatches(allMatches, selectedPlayerId, range),
    [allMatches, range, selectedPlayerId],
  );

  const ownSummary = useMemo(() => summarizeComparisonMatches(ownMatches), [ownMatches]);
  const peerSummary = useMemo(() => summarizeComparisonMatches(peerMatches), [peerMatches]);
  const allSummary = useMemo(() => summarizeComparisonMatches(allMatches), [allMatches]);

  const featureOptions = useMemo(
    () => buildFeatureOptions(ownMatches, parts, featureType),
    [featureType, ownMatches, parts],
  );

  useEffect(() => {
    if (!featureOptions.some((feature) => feature.key === featureKey)) {
      setFeatureKey(featureOptions.at(0)?.key ?? "");
    }
  }, [featureKey, featureOptions]);

  const selectedFeature = featureOptions.find((feature) => feature.key === featureKey) ?? null;
  const ownFeatureSummary = useMemo(
    () => summarizeComparisonMatches(filterMatchesByFeature(ownMatches, parts, featureType, featureKey)),
    [featureKey, featureType, ownMatches, parts],
  );
  const peerFeatureSummary = useMemo(
    () => summarizeComparisonMatches(filterMatchesByFeature(peerMatches, parts, featureType, featureKey)),
    [featureKey, featureType, parts, peerMatches],
  );
  const allFeatureSummary = useMemo(
    () => summarizeComparisonMatches(filterMatchesByFeature(allMatches, parts, featureType, featureKey)),
    [allMatches, featureKey, featureType, parts],
  );

  const overallChart = useMemo(
    () => comparisonChart(ownSummary, peerSummary, allSummary),
    [allSummary, ownSummary, peerSummary],
  );
  const featureChart = useMemo(
    () => comparisonChart(ownFeatureSummary, peerFeatureSummary, allFeatureSummary),
    [allFeatureSummary, ownFeatureSummary, peerFeatureSummary],
  );

  if (isLoading) {
    return (
      <section className="statistics-user-dashboard">
        <div className="statistics-section-heading">
          <div><small>LOGIN / PERSONAL</small><h2>あなたの分析</h2></div>
        </div>
        <div className="data-panel loading-state">ログインユーザー向け統計を復号しています…</div>
      </section>
    );
  }

  if (loadError) {
    return (
      <section className="statistics-user-dashboard">
        <div className="statistics-section-heading">
          <div><small>LOGIN / PERSONAL</small><h2>あなたの分析</h2></div>
        </div>
        <p className="form-error" role="alert">{loadError}</p>
      </section>
    );
  }

  return (
    <section className="statistics-user-dashboard" aria-labelledby="statistics-user-title">
      <div className="statistics-section-heading statistics-user-heading">
        <div>
          <small>LOGIN / PERSONAL</small>
          <h2 id="statistics-user-title">あなたの分析</h2>
        </div>
        <p>復号した大会データはブラウザのメモリ上だけで集計します。比較対象のレートは各大会の開始時点です。</p>
      </div>

      <div className="data-panel statistics-user-controls">
        <label>
          <span>ブレーダー</span>
          <select
            value={selectedPlayerId}
            disabled={linkedPlayers.length <= 1}
            onChange={(event) => setSelectedPlayerId(event.target.value)}
          >
            {linkedPlayers.map((player) => (
              <option value={player["management-id"]} key={player["management-id"]}>
                {player["player-name"]}
              </option>
            ))}
          </select>
        </label>

        <div className="statistics-rating-range-control">
          <span>同レート帯</span>
          <div className="statistics-rating-range-tabs">
            {RANGE_PRESETS.map((preset) => (
              <button
                className={rangePreset === preset.value ? "active" : ""}
                type="button"
                key={preset.value}
                onClick={() => setRangePreset(preset.value)}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <small>{range.label}</small>
        </div>

        {rangePreset === "custom" && (
          <div className="statistics-rating-range-custom">
            <label><span>下限</span><input inputMode="numeric" value={customMin} onChange={(event) => setCustomMin(event.target.value)} /></label>
            <span>〜</span>
            <label><span>上限</span><input inputMode="numeric" value={customMax} onChange={(event) => setCustomMax(event.target.value)} /></label>
          </div>
        )}
      </div>

      <div className="statistics-user-context">
        <strong>{selectedPlayer?.["player-name"] ?? selectedPlayerId}</strong>
        <span>現在レート {currentRating ?? "—"}</span>
        <span>比較帯 {range.label}</span>
      </div>

      <div className="statistics-user-summary-grid">
        <ComparisonCard label="自分" summary={ownSummary} />
        <ComparisonCard label="同レート帯" summary={peerSummary} detail={`本人を除く ${range.label}`} />
        <ComparisonCard label="全体" summary={allSummary} />
      </div>

      <article className="data-panel statistics-chart-card">
        <header><small>WIN RATE COMPARISON</small><h3>勝率比較</h3></header>
        <ChartJsCanvas ariaLabel="自分、同レート帯、全体の勝率比較" config={overallChart} height={300} />
        <dl className="statistics-comparison-details">
          <div><dt>自分 − 同レート帯</dt><dd>{signedPoint(ownSummary.winRate - peerSummary.winRate)}</dd></div>
          <div><dt>自分 − 全体</dt><dd>{signedPoint(ownSummary.winRate - allSummary.winRate)}</dd></div>
          <div><dt>平均得点</dt><dd>{ownSummary.averagePointsFor.toFixed(1)}</dd></div>
          <div><dt>平均得失点差</dt><dd>{ownSummary.averagePointDifference > 0 ? "+" : ""}{ownSummary.averagePointDifference.toFixed(1)}</dd></div>
        </dl>
      </article>

      <div className="statistics-section-heading statistics-feature-heading">
        <div><small>BEY / PART COMPARISON</small><h2>登録ベイ比較</h2></div>
        <p>実際の使用順は記録していないため、その構成を3ベイの登録デッキに含めていた試合の勝率です。</p>
      </div>

      <div className="data-panel statistics-feature-controls">
        <label>
          <span>分析単位</span>
          <select value={featureType} onChange={(event) => setFeatureType(event.target.value as BeyFeatureType)}>
            {FEATURE_TYPE_OPTIONS.map((type) => <option value={type.value} key={type.value}>{type.label}</option>)}
          </select>
        </label>
        <label>
          <span>対象</span>
          <select value={featureKey} onChange={(event) => setFeatureKey(event.target.value)}>
            {!featureOptions.length && <option value="">登録データなし</option>}
            {featureOptions.map((feature) => (
              <option value={feature.key} key={feature.key}>{feature.name} ({feature.matches}試合)</option>
            ))}
          </select>
        </label>
      </div>

      {selectedFeature ? (
        <article className="data-panel statistics-chart-card">
          <header>
            <small>{BEY_FEATURE_LABELS[featureType]}</small>
            <h3>{selectedFeature.name}</h3>
          </header>
          <ChartJsCanvas ariaLabel={`${selectedFeature.name}登録時の勝率比較`} config={featureChart} height={300} />
          <div className="statistics-user-summary-grid statistics-user-summary-grid--compact">
            <ComparisonCard label="自分" summary={ownFeatureSummary} />
            <ComparisonCard label="同レート帯" summary={peerFeatureSummary} />
            <ComparisonCard label="全体" summary={allFeatureSummary} />
          </div>
        </article>
      ) : (
        <div className="data-panel statistics-empty-panel"><p>この分析単位で本人の登録データがありません。</p></div>
      )}
    </section>
  );
}
