import { personalDeltaClass } from "@public/lib/personalDeltaDisplay";
import { PAGE_LABELS } from "@public/constants";
import { formatPercentValue, formatSignedPoints } from "@shared/numberDisplay";
import { useId, useMemo, useState } from "react";
import { moveHorizontalTab } from "@public/components/horizontalTabs";
import { PersonalAnalyticsOpponentSection } from "./PersonalAnalyticsOpponentSection";
import {
  buildPersonalAnalyticsMatches,
  buildPersonalFeatureTrends,
  buildPersonalOpponentSummaries,
  filterPersonalAnalyticsMatches,
  PERSONAL_ANALYTICS_FEATURE_LABELS,
  PERSONAL_ANALYTICS_RATING_BOUNDARIES,
  summarizePersonalAnalytics,
  splitPersonalFeatureTrends,
} from "../personalAnalytics";
import type {
  PersonalAnalyticsDashboardProps,
  PersonalAnalyticsFeatureType,
  PersonalAnalyticsFilters,
  PersonalAnalyticsRatingPreset,
} from "../types/personalAnalyticsType";
import "../personal-analytics.css";

const MINIMUM_SAMPLE_UPPER_LIMIT = 99;

const FEATURE_TYPES: PersonalAnalyticsFeatureType[] = [
  "blade",
  "blade-ratchet",
  "blade-bit",
  "blade-ratchet-bit",
  "ratchet",
  "bit",
];

const { lowerBandStart, middleBandStart, upperBandStart, highestBandStart } = PERSONAL_ANALYTICS_RATING_BOUNDARIES;

const PHASE_OPTIONS: ReadonlyArray<{ value: PersonalAnalyticsFilters["phase"]; label: string }> = [
  { value: "all", label: "予選＋決勝" },
  { value: "qualifying", label: "予選のみ" },
  { value: "final", label: "決勝のみ" },
];

const RATING_PRESETS: ReadonlyArray<{ value: PersonalAnalyticsRatingPreset; label: string }> = [
  { value: "all", label: "すべて" },
  { value: "under-1400", label: `${lowerBandStart}未満` },
  { value: "1400-1499", label: `${lowerBandStart}〜${middleBandStart - 1}` },
  { value: "1500-1599", label: `${middleBandStart}〜${upperBandStart - 1}` },
  { value: "1600-1699", label: `${upperBandStart}〜${highestBandStart - 1}` },
  { value: "1700-plus", label: `${highestBandStart}以上` },
  { value: "unrated", label: "レート対象外 / 不明" },
  { value: "custom", label: "範囲指定" },
];

function optionalNumber(value: string): number | null {
  if (!value.trim()) {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function TrendTable({
  title,
  note,
  rows,
  tone,
}: {
  title: string;
  note: string;
  rows: ReturnType<typeof buildPersonalFeatureTrends>;
  tone: "good" | "bad" | "neutral";
}) {
  return (
    <article className={`data-panel personal-analytics-trend-card personal-analytics-trend-card--${tone}`}>
      <header>
        <h3>{title}</h3>
        <p>{note}</p>
      </header>
      {!rows.length ? (
        <p className="personal-analytics-empty">現在の条件では表示できる傾向がありません。</p>
      ) : (
        <div className="table-scroll">
          <table className="personal-analytics-table">
            <thead>
              <tr><th>登録構成の特徴</th><th>勝率</th><th>平均との差</th><th>勝敗</th></tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={`${row.source}:${row.type}:${row.key}`}>
                  <th scope="row" data-label="登録構成の特徴">{row.name}</th>
                  <td data-label="勝率">{formatPercentValue(row.winRate)}</td>
                  <td data-label="平均との差" className={personalDeltaClass(row.delta)}>
                    {formatSignedPoints(row.delta)}
                  </td>
                  <td data-label="勝敗">{row.wins}-{row.losses}<small>{row.matches}試合</small></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}

/**
 * private-dataはログインユーザー向け統計のデータ取得で復号済み。
 * ここではブラウザのメモリ上だけで絞り込み・再集計し、分析結果を保存しません。
 */
export function PersonalAnalyticsDashboard({
  personalData,
  parts,
  playerNames,
  partNames,
}: PersonalAnalyticsDashboardProps) {
  const [tournamentId, setTournamentId] = useState("");
  const [phase, setPhase] = useState<PersonalAnalyticsFilters["phase"]>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [ratingPreset, setRatingPreset] = useState<PersonalAnalyticsRatingPreset>("all");
  const [ratingMin, setRatingMin] = useState("");
  const [ratingMax, setRatingMax] = useState("");
  const [minimumSample, setMinimumSample] = useState(3);
  const [featureType, setFeatureType] = useState<PersonalAnalyticsFeatureType>("blade-ratchet-bit");
  const featureTabId = useId();

  const allMatches = useMemo(
    () => buildPersonalAnalyticsMatches(personalData),
    [personalData],
  );

  const filters = useMemo<PersonalAnalyticsFilters>(() => ({
    tournamentId,
    phase,
    from,
    to,
    ratingPreset,
    ratingMin: optionalNumber(ratingMin),
    ratingMax: optionalNumber(ratingMax),
  }), [from, phase, ratingMax, ratingMin, ratingPreset, to, tournamentId]);

  const filteredMatches = useMemo(
    () => filterPersonalAnalyticsMatches(allMatches, filters),
    [allMatches, filters],
  );
  const summary = useMemo(
    () => summarizePersonalAnalytics(filteredMatches),
    [filteredMatches],
  );

  const opponentTrends = useMemo(() => buildPersonalFeatureTrends(
    filteredMatches,
    parts,
    "opponent",
    featureType,
    minimumSample,
    summary.winRate,
  ), [featureType, filteredMatches, minimumSample, parts, summary.winRate]);

  const ownTrends = useMemo(() => buildPersonalFeatureTrends(
    filteredMatches,
    parts,
    "own",
    featureType,
    minimumSample,
    summary.winRate,
  ), [featureType, filteredMatches, minimumSample, parts, summary.winRate]);

  const { higher: easyOpponentTrends, lower: hardOpponentTrends } = useMemo(
    () => splitPersonalFeatureTrends(opponentTrends), [opponentTrends],
  );
  const { higher: ownHighPerformingTrends, lower: ownUnderperformingTrends } = useMemo(
    () => splitPersonalFeatureTrends(ownTrends), [ownTrends],
  );

  const opponents = useMemo(
    () => buildPersonalOpponentSummaries(filteredMatches),
    [filteredMatches],
  );
  const tournamentOptions = useMemo(
    () => [...personalData.tournaments]
      .sort((left, right) => right.index["held-on"].localeCompare(left.index["held-on"])),
    [personalData.tournaments],
  );

  function resetFilters() {
    setTournamentId("");
    setPhase("all");
    setFrom("");
    setTo("");
    setRatingPreset("all");
    setRatingMin("");
    setRatingMax("");
    setMinimumSample(3);
  }

  return (
    <section className="personal-subsection personal-analytics-dashboard">
      <div className="personal-analytics-title">
        <div>
          <span>PERSONAL ANALYTICS</span>
          <h2>{PAGE_LABELS["battle-analysis"]}</h2>
        </div>
        <p>
          登録ベイと勝敗の相関を分析します。
        </p>
      </div>

      <div className="data-panel personal-analytics-filter-panel">
        <div className="personal-analytics-filter-grid">
          <label>
            <span>大会</span>
            <select value={tournamentId} onChange={(event) => setTournamentId(event.target.value)}>
              <option value="">すべての大会</option>
              {tournamentOptions.map((tournament) => (
                <option
                  value={tournament.index["tournament-id"]}
                  key={tournament.index["tournament-id"]}
                >
                  {tournament.index["held-on"]}｜{tournament.index["tournament-name"]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>試合区分</span>
            <select
              value={phase}
              onChange={(event) => {
                const selection = PHASE_OPTIONS.find(option => option.value === event.target.value);
                if (selection) setPhase(selection.value);
              }}
            >
              {PHASE_OPTIONS.map((option) => (
                <option value={option.value} key={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label>
            <span>開始日</span>
            <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label>
            <span>終了日</span>
            <input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          </label>
          <label>
            <span>相手の大会開始レート</span>
            <select
              value={ratingPreset}
              onChange={(event) => {
                const selection = RATING_PRESETS.find(option => option.value === event.target.value);
                if (selection) setRatingPreset(selection.value);
              }}
            >
              {RATING_PRESETS.map((preset) => (
                <option value={preset.value} key={preset.value}>{preset.label}</option>
              ))}
            </select>
          </label>
          {ratingPreset === "custom" && (
            <div className="personal-analytics-range">
              <label>
                <span>最低</span>
                <input
                  inputMode="numeric"
                  value={ratingMin}
                  placeholder="例 1450"
                  onChange={(event) => setRatingMin(event.target.value)}
                />
              </label>
              <label>
                <span>最高</span>
                <input
                  inputMode="numeric"
                  value={ratingMax}
                  placeholder="例 1650"
                  onChange={(event) => setRatingMax(event.target.value)}
                />
              </label>
            </div>
          )}
          <label>
            <span>傾向の最低試合数</span>
            <input
              type="number"
              min={1}
              max={MINIMUM_SAMPLE_UPPER_LIMIT}
              value={minimumSample}
              onChange={(event) => {
                const next = Number.parseInt(event.target.value, 10);
                setMinimumSample(Number.isNaN(next) ? 1 : Math.min(MINIMUM_SAMPLE_UPPER_LIMIT, Math.max(1, next)));
              }}
            />
          </label>
        </div>
        <div className="personal-analytics-filter-footer">
          <button className="secondary-button" type="button" onClick={resetFilters}>条件をリセット</button>
        </div>
      </div>

      <div className="personal-analytics-summary-grid">
        <article className="data-panel">
          <span>対象試合</span>
          <strong>{summary.matches}</strong>
          <small>{summary.wins}勝 {summary.losses}敗</small>
        </article>
        <article className="data-panel">
          <span>対象勝率</span>
          <strong>{formatPercentValue(summary.winRate)}</strong>
          <small>傾向差の基準</small>
        </article>
        <article className="data-panel">
          <span>相手平均開始レート</span>
          <strong>{summary.averageOpponentRating ?? "—"}</strong>
          <small>{summary.ratedMatches}/{summary.matches}試合で算出可</small>
        </article>
        <article className="data-panel">
          <span>得失点</span>
          <strong>{summary.pointsFor} - {summary.pointsAgainst}</strong>
          <small>分析対象試合</small>
        </article>
      </div>

      <div className="personal-analytics-feature-tabs" role="tablist" aria-label="構成分析の単位" onKeyDown={moveHorizontalTab}>
        {FEATURE_TYPES.map((type) => (
          <button
            type="button"
            role="tab"
            id={`${featureTabId}-tab-${type}`}
            aria-controls={`${featureTabId}-panel-${type}`}
            aria-selected={featureType === type}
            tabIndex={featureType === type ? 0 : -1}
            onClick={() => setFeatureType(type)}
            key={type}
          >
            {PERSONAL_ANALYTICS_FEATURE_LABELS[type]}
          </button>
        ))}
      </div>

      <p className="personal-analytics-delta-note" id={`${featureTabId}-note`}>
        傾向差 ＝ 該当する登録構成を含む試合の勝率 − 現在の絞り込み条件における自分の平均勝率。
        同じ特徴が3ベイ内に複数あっても1試合につき1回だけ数えます。
      </p>

      {FEATURE_TYPES.map(type => {
        const isActive = featureType === type;
        return (
          <div
            key={type}
            id={`${featureTabId}-panel-${type}`}
            role="tabpanel"
            aria-labelledby={`${featureTabId}-tab-${type}`}
            aria-describedby={`${featureTabId}-note`}
            hidden={!isActive}
            tabIndex={isActive ? 0 : -1}
            className={isActive ? "personal-analytics-trend-grid" : undefined}
          >
            {isActive && <>
              <TrendTable
                title="相手登録構成：得意傾向"
                note="この特徴を相手の登録3ベイが含む試合で、自分の勝率が平均より高い順。"
                rows={easyOpponentTrends}
                tone="good"
              />
              <TrendTable
                title="相手登録構成：苦手傾向"
                note="この特徴を相手の登録3ベイが含む試合で、自分の勝率が平均より低い順。"
                rows={hardOpponentTrends}
                tone="bad"
              />
              <TrendTable
                title="自分の登録構成：高調傾向"
                note="自分の登録3ベイがこの特徴を含む大会で、自分の平均より勝率が高い順。"
                rows={ownHighPerformingTrends}
                tone="good"
              />
              <TrendTable
                title="自分の登録構成：低調傾向"
                note="自分の登録3ベイがこの特徴を含む大会で、自分の勝率が平均より低い順。"
                rows={ownUnderperformingTrends}
                tone="neutral"
              />
            </>}
          </div>
        );
      })}

      <PersonalAnalyticsOpponentSection opponents={opponents} playerNames={playerNames} partNames={partNames} />
    </section>
  );
}
