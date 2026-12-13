import { personalDeltaClass } from "@public/lib/personalDeltaDisplay";
import { formatPercentValue, formatSignedPoints } from "@shared/numberDisplay";
import { useEffect, useMemo, useState } from "react";
import type { PartsData } from "@shared/types";
import { formatHeldOn } from "../../../lib/date";
import {
  buildPersonalAnalyticsMatches,
  buildPersonalFeatureTrends,
  buildPersonalOpponentSummaries,
  filterPersonalAnalyticsMatches,
  PERSONAL_ANALYTICS_FEATURE_LABELS,
  summarizePersonalAnalytics,
} from "../personalAnalytics";
import type {
  PersonalAnalyticsData,
  PersonalAnalyticsFeatureType,
  PersonalAnalyticsFilters,
  PersonalAnalyticsRatingPreset,
  PersonalOpponentSummary,
} from "../personalAnalyticsTypes";
import "../personal-analytics.css";

interface PersonalAnalyticsDashboardProps {
  personalData: PersonalAnalyticsData;
  parts: PartsData;
  playerNames: ReadonlyMap<string, string>;
  partNames: ReadonlyMap<string, string>;
}

const FEATURE_TYPES: PersonalAnalyticsFeatureType[] = [
  "blade",
  "blade-ratchet",
  "blade-bit",
  "blade-ratchet-bit",
  "ratchet",
  "bit",
];

const PHASE_OPTIONS: ReadonlyArray<{ value: PersonalAnalyticsFilters["phase"]; label: string }> = [
  { value: "all", label: "予選＋決勝" },
  { value: "qualifying", label: "予選のみ" },
  { value: "final", label: "決勝のみ" },
];

const RATING_PRESETS: ReadonlyArray<{ value: PersonalAnalyticsRatingPreset; label: string }> = [
  { value: "all", label: "すべて" },
  { value: "under-1400", label: "1400未満" },
  { value: "1400-1499", label: "1400〜1499" },
  { value: "1500-1599", label: "1500〜1599" },
  { value: "1600-1699", label: "1600〜1699" },
  { value: "1700-plus", label: "1700以上" },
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

function scoreClass(isWin: boolean): string {
  return isWin
    ? "personal-analytics-result personal-analytics-result--win"
    : "personal-analytics-result personal-analytics-result--loss";
}

function beyText(
  parts: { parts: string[] },
  partNames: ReadonlyMap<string, string>,
): string {
  return parts.parts.map((partId) => partNames.get(partId) ?? partId).join(" / ");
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

function OpponentDetail({
  summary,
  playerNames,
  partNames,
}: {
  summary: PersonalOpponentSummary;
  playerNames: ReadonlyMap<string, string>;
  partNames: ReadonlyMap<string, string>;
}) {
  const opponentName = playerNames.get(summary.opponentId) ?? summary.opponentId;

  return (
    <article className="data-panel personal-opponent-detail">
      <header className="personal-opponent-detail__header">
        <div>
          <span>OPPONENT DETAIL</span>
          <h3>{opponentName}</h3>
        </div>
        <dl>
          <div><dt>対戦</dt><dd>{summary.matches}</dd></div>
          <div><dt>勝敗</dt><dd>{summary.wins}-{summary.losses}</dd></div>
          <div><dt>勝率</dt><dd>{formatPercentValue(summary.winRate)}</dd></div>
          <div><dt>得失点</dt><dd>{summary.pointsFor}-{summary.pointsAgainst}</dd></div>
        </dl>
      </header>

      <div className="personal-opponent-meetings">
        {summary.meetings.map((meeting) => (
          <section key={meeting.matchId}>
            <div className="personal-opponent-meeting__summary">
              <div>
                <strong>{formatHeldOn(meeting.heldOn)}｜{meeting.tournamentName}</strong>
                <span>{meeting.phase === "qualifying" ? "予選" : "決勝"} / 相手開始レート {meeting.opponentStartRating ?? "—"}</span>
              </div>
              <div>
                <strong>{meeting.ownScore} - {meeting.opponentScore}</strong>
                <span className={scoreClass(meeting.isWin)}>{meeting.isWin ? "勝ち" : "負け"}</span>
              </div>
            </div>
            <div className="personal-opponent-meeting__beys">
              <strong>相手の登録ベイ</strong>
              {meeting.opponentBeys.length ? meeting.opponentBeys.map((bey, index) => (
                <span key={`${meeting.matchId}:${index}`}>#{index + 1} {beyText(bey, partNames)}</span>
              )) : <span>登録なし</span>}
            </div>
          </section>
        ))}
      </div>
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
  const [selectedOpponentId, setSelectedOpponentId] = useState("");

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

  const easyOpponentTrends = useMemo(
    () => opponentTrends
      .filter((row) => row.delta > 0)
      .sort((left, right) => right.delta - left.delta || right.matches - left.matches)
      .slice(0, 8),
    [opponentTrends],
  );
  const hardOpponentTrends = useMemo(
    () => opponentTrends
      .filter((row) => row.delta < 0)
      .slice(0, 8),
    [opponentTrends],
  );
  const ownHighPerformingTrends = useMemo(
    () => ownTrends
      .filter((row) => row.delta > 0)
      .sort((left, right) => right.delta - left.delta || right.matches - left.matches)
      .slice(0, 8),
    [ownTrends],
  );
  const ownUnderperformingTrends = useMemo(
    () => ownTrends
      .filter((row) => row.delta < 0)
      .slice(0, 8),
    [ownTrends],
  );

  const opponents = useMemo(
    () => buildPersonalOpponentSummaries(filteredMatches),
    [filteredMatches],
  );
  const selectedOpponent = opponents.find((row) => row.opponentId === selectedOpponentId) ?? null;

  useEffect(() => {
    if (selectedOpponentId && !opponents.some((row) => row.opponentId === selectedOpponentId)) {
      setSelectedOpponentId("");
    }
  }, [opponents, selectedOpponentId]);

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
          <h2>詳細対戦分析</h2>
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
              max={99}
              value={minimumSample}
              onChange={(event) => {
                const next = Number.parseInt(event.target.value, 10);
                setMinimumSample(Number.isNaN(next) ? 1 : Math.min(99, Math.max(1, next)));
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

      <div className="personal-analytics-feature-tabs" role="tablist" aria-label="構成分析の単位">
        {FEATURE_TYPES.map((type) => (
          <button
            type="button"
            role="tab"
            aria-selected={featureType === type}
            onClick={() => setFeatureType(type)}
            key={type}
          >
            {PERSONAL_ANALYTICS_FEATURE_LABELS[type]}
          </button>
        ))}
      </div>

      <p className="personal-analytics-delta-note">
        傾向差 ＝ 該当する登録構成を含む試合の勝率 − 現在の絞り込み条件における自分の平均勝率。
        同じ特徴が3ベイ内に複数あっても1試合につき1回だけ数えます。
      </p>

      <div className="personal-analytics-trend-grid">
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
      </div>

      <div className="personal-analytics-section-heading">
        <div>
          <span>HEAD TO HEAD</span>
          <h3>対戦相手別</h3>
        </div>
        <p>相手を選ぶと、大会ごとのスコア・相手開始レート・その大会での登録ベイを確認できます。</p>
      </div>

      {!opponents.length ? (
        <div className="data-panel empty-state"><p>現在の条件に該当する対戦はありません。</p></div>
      ) : (
        <>
          <div className="data-panel table-scroll">
            <table className="personal-analytics-table personal-opponent-table">
              <thead>
                <tr><th>対戦相手</th><th>対戦</th><th>勝敗</th><th>勝率</th><th>得失点</th><th>詳細</th></tr>
              </thead>
              <tbody>
                {opponents.map((opponent) => (
                  <tr key={opponent.opponentId}>
                    <th scope="row">{playerNames.get(opponent.opponentId) ?? opponent.opponentId}</th>
                    <td>{opponent.matches}</td>
                    <td>{opponent.wins}-{opponent.losses}</td>
                    <td>{formatPercentValue(opponent.winRate)}</td>
                    <td>{opponent.pointsFor}-{opponent.pointsAgainst}</td>
                    <td>
                      <button
                        className="personal-analytics-detail-button"
                        type="button"
                        aria-pressed={selectedOpponentId === opponent.opponentId}
                        onClick={() => {
                          setSelectedOpponentId((current) => {
                            return current === opponent.opponentId ? "" : opponent.opponentId;
                          });
                        }}
                      >
                        {selectedOpponentId === opponent.opponentId ? "閉じる" : "見る"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {selectedOpponent && (
            <OpponentDetail
              summary={selectedOpponent}
              playerNames={playerNames}
              partNames={partNames}
            />
          )}
        </>
      )}
    </section>
  );
}
