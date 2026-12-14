import { PublicFormError } from "@public/components/PublicFormError";
import { PublicLoadingPanel } from "@public/components/PublicLoadingPanel";
import { formatPercentValue, formatSignedPoints } from "@shared/numberDisplay";
import { useMemo, useState } from "react";
import type { User } from "firebase/auth";
import type { ChartConfiguration } from "chart.js";
import type { PartsData, PublicTournamentIndexEntry } from "@shared/types";
import type { DerivedRankingEntry } from "@public/lib/publicData";
import { ChartJsCanvas } from "./ChartJsCanvas";
import { PersonalAnalyticsDashboard } from "./PersonalAnalyticsDashboard";
import { BEY_FEATURE_LABELS, type BeyFeatureType } from "@public/lib/beyFeatures";
import {
  FEATURE_TYPE_OPTIONS,
  buildFeatureOptions,
  buildRatingRange,
  buildStatisticsPerspectiveMatches,
  filterMatchesByFeature,
  filterReferenceMatches,
  summarizeComparisonMatches,
} from "../authenticatedStatistics";
import type { StatisticsComparisonSummary } from "../types";
import { useAuthenticatedStatisticsData } from "../useAuthenticatedStatisticsData";

interface AuthenticatedStatisticsDashboardProps {
  user: User;
  parts: PartsData;
  ranking: DerivedRankingEntry[];
  tournaments: PublicTournamentIndexEntry[];
  revision?: number;
  playerNames: ReadonlyMap<string, string>;
}

interface ComparisonCardProps {
  label: string;
  summary: StatisticsComparisonSummary;
  detail?: string;
}

const DEFAULT_RANGE_MIN = "1500";
const DEFAULT_RANGE_MAX = "";

function optionalNumber(value: string): number | null {
  if (!value.trim()) {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function ComparisonCard({ label, summary, detail }: ComparisonCardProps) {
  return (
    <article className="statistics-user-summary-card">
      <small>{label}</small>
      <strong>{formatPercentValue(summary.winRate)}</strong>
      <span>{summary.wins}勝 {summary.losses}敗 / {summary.matches}試合</span>
      {detail && <em>{detail}</em>}
    </article>
  );
}

function winRateComparisonChart(
  own: StatisticsComparisonSummary,
  reference: StatisticsComparisonSummary,
  all: StatisticsComparisonSummary,
  rangeLabel: string,
): ChartConfiguration<"bar"> {
  return {
    type: "bar",
    data: {
      labels: ["自分", rangeLabel, "全体"],
      datasets: [{
        label: "勝率",
        data: [own.winRate, reference.winRate, all.winRate],
        backgroundColor: ["#ff9d00", "#d8d8d2", "#656560"],
        borderColor: ["#ffb326", "#f7f7f3", "#9a9a94"],
        borderWidth: 1,
        borderRadius: 5,
      }],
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

function scoreComparisonChart(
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
          data: [own.averagePointsAgainst, reference.averagePointsAgainst, all.averagePointsAgainst],
          backgroundColor: "#d8d8d2",
          borderColor: "#f7f7f3",
          borderWidth: 1,
          borderRadius: 4,
        },
        {
          label: "平均得失点差",
          data: [own.averagePointDifference, reference.averagePointDifference, all.averagePointDifference],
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

export function AuthenticatedStatisticsDashboard({
  user,
  parts,
  ranking,
  tournaments,
  revision,
  playerNames,
}: AuthenticatedStatisticsDashboardProps) {
  const {
    linkedPlayers,
    selectedPlayerId,
    setSelectedPlayerId,
    tournaments: decryptedTournaments,
    role,
    isLoading,
    loadError,
  } = useAuthenticatedStatisticsData(user, tournaments, revision);

  const isAdmin = !!role;
  const isScopedAdmin = role === "admin";
  const [rangeMin, setRangeMin] = useState(DEFAULT_RANGE_MIN);
  const [rangeMax, setRangeMax] = useState(DEFAULT_RANGE_MAX);
  const [featureType, setFeatureType] = useState<BeyFeatureType>("blade-ratchet-bit");
  const [requestedFeatureKey, setFeatureKey] = useState("");

  const selectedPlayer = linkedPlayers.find((player) => {
    return player["management-id"] === selectedPlayerId;
  }) ?? null;
  const partNames = useMemo(() => new Map(
    parts.parts.map((part) => [part["part-id"], part.name]),
  ), [parts.parts]);
  const personalAnalyticsData = useMemo(() => selectedPlayerId ? {
    playerId: selectedPlayerId,
    tournaments: decryptedTournaments.filter((tournament) => {
      return tournament.index["participant-ids"].includes(selectedPlayerId);
    }),
  } : null, [decryptedTournaments, selectedPlayerId]);
  const rankingEntry = ranking.find((entry) => entry["player-id"] === selectedPlayerId) ?? null;
  const currentRating = rankingEntry?.rating ?? null;
  const range = useMemo(
    () => buildRatingRange(optionalNumber(rangeMin), optionalNumber(rangeMax)),
    [rangeMax, rangeMin],
  );

  const allMatches = useMemo(
    () => buildStatisticsPerspectiveMatches(decryptedTournaments),
    [decryptedTournaments],
  );
  const ownMatches = useMemo(
    () => allMatches.filter((match) => match.actorId === selectedPlayerId),
    [allMatches, selectedPlayerId],
  );
  const referenceMatches = useMemo(
    () => filterReferenceMatches(allMatches, selectedPlayerId, range),
    [allMatches, range, selectedPlayerId],
  );
  const allReferenceMatches = useMemo(
    () => allMatches.filter((match) => match.actorId !== selectedPlayerId),
    [allMatches, selectedPlayerId],
  );

  const ownSummary = useMemo(() => summarizeComparisonMatches(ownMatches), [ownMatches]);
  const referenceSummary = useMemo(
    () => summarizeComparisonMatches(referenceMatches),
    [referenceMatches],
  );
  const allSummary = useMemo(
    () => summarizeComparisonMatches(allReferenceMatches),
    [allReferenceMatches],
  );

  const featureOptions = useMemo(
    () => buildFeatureOptions(ownMatches, parts, featureType),
    [featureType, ownMatches, parts],
  );

  const selectedFeature = featureOptions.find((feature) => feature.key === requestedFeatureKey)
    ?? featureOptions.at(0)
    ?? null;
  const featureKey = selectedFeature?.key ?? "";
  if (requestedFeatureKey !== featureKey) {
    // 比較の3集計は表示する候補と同じキーで計算する。
    setFeatureKey(featureKey);
  }
  const ownFeatureSummary = useMemo(
    () => summarizeComparisonMatches(filterMatchesByFeature(ownMatches, parts, featureType, featureKey)),
    [featureKey, featureType, ownMatches, parts],
  );
  const referenceFeatureSummary = useMemo(
    () => summarizeComparisonMatches(filterMatchesByFeature(referenceMatches, parts, featureType, featureKey)),
    [featureKey, featureType, parts, referenceMatches],
  );
  const allFeatureSummary = useMemo(
    () => summarizeComparisonMatches(filterMatchesByFeature(allReferenceMatches, parts, featureType, featureKey)),
    [allReferenceMatches, featureKey, featureType, parts],
  );

  const overallChart = useMemo(
    () => winRateComparisonChart(ownSummary, referenceSummary, allSummary, range.label),
    [allSummary, ownSummary, range.label, referenceSummary],
  );
  const scoreChart = useMemo(
    () => scoreComparisonChart(ownSummary, referenceSummary, allSummary, range.label),
    [allSummary, ownSummary, range.label, referenceSummary],
  );
  const featureChart = useMemo(
    () => winRateComparisonChart(
      ownFeatureSummary,
      referenceFeatureSummary,
      allFeatureSummary,
      range.label,
    ),
    [allFeatureSummary, ownFeatureSummary, range.label, referenceFeatureSummary],
  );

  let comparisonDescription = "自分の全戦績を、指定した大会開始時レート帯と全体で比較します。";
  if (isScopedAdmin) {
    comparisonDescription = "選択したプレイヤーの担当大会での戦績を、指定した大会開始時レート帯と担当大会全体で比較します。";
  } else if (isAdmin) {
    comparisonDescription = "選択したプレイヤーの全戦績を、指定した大会開始時レート帯と全体で比較します。";
  }

  if (isLoading || loadError) {
    return (
      <section className="statistics-user-dashboard" aria-labelledby="statistics-user-title">
        <div className="statistics-section-heading">
          <div><small>LOGIN / PERSONAL</small><h2 id="statistics-user-title">あなたの分析</h2></div>
        </div>
        {isLoading
          ? <PublicLoadingPanel message="ログインユーザー向け統計を復号しています…" />
          : <PublicFormError message={loadError} />}
      </section>
    );
  }

  return (
    <section className="statistics-user-dashboard" aria-labelledby="statistics-user-title">
      <div className="statistics-section-heading statistics-user-heading">
        <div>
          <small>{isAdmin ? "ADMIN / PLAYER ANALYTICS" : "LOGIN / PERSONAL"}</small>
          <h2 id="statistics-user-title">{isAdmin ? "プレイヤー分析（管理者閲覧）" : "あなたの分析"}</h2>
        </div>
        <p>{comparisonDescription} 復号データはブラウザのメモリ上だけで集計します。</p>
      </div>

      {isAdmin && (
        <p className="statistics-admin-view-note"><strong>管理者閲覧モード：</strong> {isScopedAdmin ? "担当する公開大会の参加選手を切り替えて統計を確認できます。" : "全プレイヤーを切り替えて統計を確認できます。"}</p>
      )}

      <div className="data-panel statistics-user-controls">
        <label>
          <span>{isAdmin ? "閲覧するプレイヤー" : "ブレーダー"}</span>
          <select
            value={selectedPlayerId}
            disabled={linkedPlayers.length <= 1}
            onChange={(event) => setSelectedPlayerId(event.target.value)}
          >
            {linkedPlayers.map((player) => (
              <option value={player["management-id"]} key={player["management-id"]}>
                {isAdmin ? `${player["player-name"]}（${player["management-id"]}）` : player["player-name"]}
              </option>
            ))}
          </select>
        </label>

        <div className="statistics-rating-range-control">
          <div className="statistics-rating-range-heading">
            <span>比較レート帯</span>
            <button
              type="button"
              onClick={() => {
                setRangeMin(DEFAULT_RANGE_MIN);
                setRangeMax(DEFAULT_RANGE_MAX);
              }}
            >
              1500以上に戻す
            </button>
          </div>
          <div className="statistics-rating-range-custom statistics-rating-range-custom--inline">
            <label><span>下限</span><input inputMode="numeric" value={rangeMin} onChange={(event) => setRangeMin(event.target.value)} /></label>
            <span>〜</span>
            <label><span>上限</span><input inputMode="numeric" placeholder="上限なし" value={rangeMax} onChange={(event) => setRangeMax(event.target.value)} /></label>
          </div>
          <small className={range.available ? "" : "statistics-rating-range-error"}>{range.label}</small>
        </div>
      </div>

      <div className="statistics-user-context">
        <strong>{selectedPlayer?.["player-name"] ?? selectedPlayerId}</strong>
        <span>現在レート {currentRating ?? "—"}</span>
        <span>比較対象 {range.label}</span>
        <span>比較値は本人を除外</span>
      </div>

      <div className="statistics-user-summary-grid">
        <ComparisonCard label="自分" summary={ownSummary} detail="自分の全対象試合" />
        <ComparisonCard label={range.label} summary={referenceSummary} detail="指定帯・本人を除く" />
        <ComparisonCard label="全体" summary={allSummary} detail="本人を除く全レート" />
      </div>

      <div className="statistics-comparison-chart-grid">
        <article className="data-panel statistics-chart-card">
          <header><small>WIN RATE COMPARISON</small><h3>勝率比較</h3></header>
          <ChartJsCanvas ariaLabel={`自分、${range.label}、全体の勝率比較`} config={overallChart} height={300} />
          <dl className="statistics-comparison-details statistics-comparison-details--two">
            <div><dt>自分 − {range.label}</dt><dd>{formatSignedPoints(ownSummary.winRate - referenceSummary.winRate)}</dd></div>
            <div><dt>自分 − 全体</dt><dd>{formatSignedPoints(ownSummary.winRate - allSummary.winRate)}</dd></div>
          </dl>
        </article>

        <article className="data-panel statistics-chart-card">
          <header><small>SCORE COMPARISON</small><h3>得点・失点・得失点差</h3></header>
          <ChartJsCanvas ariaLabel={`自分、${range.label}、全体の得点、失点、得失点差比較`} config={scoreChart} height={300} />
        </article>
      </div>

      <div className="statistics-section-heading statistics-feature-heading">
        <div><small>BEY / PART COMPARISON</small><h2>登録ベイ比較</h2></div>
        <p>実際の使用順は記録していないため、その構成を3ベイの登録デッキに含めていた試合の勝率です。</p>
      </div>

      <div className="data-panel statistics-feature-controls">
        <label>
          <span>分析単位</span>
          <select value={featureType} onChange={(event) => {
            const option = FEATURE_TYPE_OPTIONS.find(({ value }) => value === event.currentTarget.value);
            if (option) setFeatureType(option.value);
          }}>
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
            <ComparisonCard label={range.label} summary={referenceFeatureSummary} />
            <ComparisonCard label="全体" summary={allFeatureSummary} />
          </div>
        </article>
      ) : (
        <div className="data-panel statistics-empty-panel"><p>この分析単位で本人の登録データがありません。</p></div>
      )}

      {personalAnalyticsData && (
        <PersonalAnalyticsDashboard
          key={personalAnalyticsData.playerId}
          personalData={personalAnalyticsData}
          parts={parts}
          playerNames={playerNames}
          partNames={partNames}
        />
      )}
    </section>
  );
}
