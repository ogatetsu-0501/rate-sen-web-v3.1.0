import { competitionRanking, RANKING_PODIUM_LIMIT } from "@public/lib/competitionRanking";
import { EMPTY_RANKING_MESSAGE, PAGE_LABELS } from "@public/constants";
import { formatPercentValue } from "@shared/numberDisplay";
import { formatDateWithSlashes } from "@shared/date";
import type {
  PublicStatisticsData,
  PublicTournamentIndexEntry,
} from "@shared/types";
import type { DerivedRankingEntry } from "@public/lib/publicData";
import type { PageKey } from "@public/features/navigation/types";
import { buildAdoptionOverviewRows } from "@public/features/statistics/adoptionOverview";
import "./home-feature-preview.css";

interface HomeFeaturePreviewProps {
  ranking: DerivedRankingEntry[];
  tournaments: PublicTournamentIndexEntry[];
  statistics: PublicStatisticsData;
  playerNames: Map<string, string>;
  onNavigate: (page: PageKey) => void;
}

const SAMPLE_LABELS = ["A", "B", "C", "D", "E", "F", "G", "H"] as const;
const SAMPLE_OMITTED_MATCHUPS = new Set(["A:H", "B:G", "C:F", "D:E"]);

function pairKey(left: string, right: string): string {
  return [left, right].sort().join(":");
}

function topAdoptedParts(statistics: PublicStatisticsData) {
  const cumulative = statistics.cumulative;
  if (!cumulative) {
    return [];
  }
  return buildAdoptionOverviewRows(cumulative).slice(0, 3);
}

function topBladeBitWinRates(statistics: PublicStatisticsData) {
  const group = statistics.cumulative?.customs.find((custom) => custom.type === "blade-bit");
  if (!group) {
    return [];
  }
  return group.ranking
    .filter((entry) => entry["win-rate"] !== null)
    .sort((left, right) => {
      return (right["win-rate"] ?? -1) - (left["win-rate"] ?? -1)
        || right["match-count"] - left["match-count"]
        || right["adoption-rate"] - left["adoption-rate"]
        || left.name.localeCompare(right.name, "ja");
    })
    .slice(0, 3);
}

function PreviewAction({ page, label, onNavigate }: {
  page: PageKey;
  label: string;
  onNavigate: (page: PageKey) => void;
}) {
  return (
    <button className="home-feature-card__action" type="button" onClick={() => onNavigate(page)}>
      <span>{label}</span>
      <b aria-hidden="true">→</b>
    </button>
  );
}

function StatisticsRows({ rows }: {
  rows: Array<{ key: string; name: string; meta?: string; value: string }>;
}) {
  if (!rows.length) {
    return <p className="home-feature-card__empty">まだ集計データがありません。</p>;
  }
  return (
    <ol className="home-feature-ranking-list">
      {rows.map((item, index) => (
        <li key={`${item.key}-${index}`}>
          <span>{index + 1}</span>
          <div>
            <strong>{item.name}</strong>
            {!!item.meta && <small>{item.meta}</small>}
          </div>
          <b>{item.value}</b>
        </li>
      ))}
    </ol>
  );
}

function RoundRobinSample() {
  return (
    <div className="home-round-robin-preview">
      <div className="home-round-robin-preview__caption">
        <strong>8人 / 1人6試合</strong>
        <span>斜線 = 対戦なし</span>
      </div>
      <div className="home-round-robin-preview__scroll">
        <table aria-label="8人6戦総当たり表サンプル">
          <thead>
            <tr>
              <th aria-label="参加者" />
              {SAMPLE_LABELS.map((label) => <th scope="col" key={label}>{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {SAMPLE_LABELS.map((rowLabel) => (
              <tr key={rowLabel}>
                <th scope="row">{rowLabel}</th>
                {SAMPLE_LABELS.map((columnLabel) => {
                  const isSampleMatchupDisabled = rowLabel === columnLabel
                    || SAMPLE_OMITTED_MATCHUPS.has(pairKey(rowLabel, columnLabel));
                  return (
                    <td aria-label={isSampleMatchupDisabled ? "対戦なし" : "対戦あり"} className={isSampleMatchupDisabled ? "home-round-robin-preview__disabled" : undefined} key={columnLabel}>
                      {isSampleMatchupDisabled && (
                        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                          <line x1="0" y1="0" x2="100" y2="100" />
                        </svg>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function HomeFeaturePreview({
  ranking,
  tournaments,
  statistics,
  playerNames,
  onNavigate,
}: HomeFeaturePreviewProps) {
  const podium: Array<DerivedRankingEntry & { rank: number }> = [];
  for (const [entry, rank] of competitionRanking(ranking)) {
    podium.push({ ...entry, rank });
    if (podium.length === RANKING_PODIUM_LIMIT) break;
  }
  const latestTournament = tournaments.at(0) ?? null;
  const adoptedParts = topAdoptedParts(statistics);
  const bladeBitWinRates = topBladeBitWinRates(statistics);

  return (
    <section className="home-section home-feature-section" aria-labelledby="home-features-title">
      <header className="home-section__heading">
        <div><p className="eyebrow">EXPLORE</p><h2 id="home-features-title">BEYRateを見る・使う</h2></div>
        <span>RANKING / HISTORY / STATS / TOOLS</span>
      </header>

      <div className="home-feature-grid">
        <article className="home-feature-card home-feature-card--ranking">
          <header><small>RANKING</small><h3>レートランキング</h3></header>
          {!podium.length ? (
            <p className="home-feature-card__empty">{EMPTY_RANKING_MESSAGE}</p>
          ) : (
            <ol className="home-feature-ranking-list">
              {podium.map((entry) => (
                <li key={entry["player-id"]}>
                  <span>{entry.rank}</span>
                  <strong>{playerNames.get(entry["player-id"]) ?? entry["player-id"]}</strong>
                  <b>{entry.rating}</b>
                </li>
              ))}
            </ol>
          )}
          <PreviewAction page="ranking" label="ランキングを詳しく見る" onNavigate={onNavigate} />
        </article>

        <article className="home-feature-card home-feature-card--history">
          <header><small>RECENT RESULT</small><h3>{PAGE_LABELS["tournament-history"]}</h3></header>
          {!latestTournament ? (
            <p className="home-feature-card__empty">確定済み大会はまだありません。</p>
          ) : (
            <>
              <div className="home-feature-tournament-title">
                <strong>{latestTournament["tournament-name"]}</strong>
                <span>{formatDateWithSlashes(latestTournament["held-on"])}</span>
              </div>
              <ol className="home-feature-placement-list">
                {latestTournament["top-four"].slice(0, 4).map((playerId, index) => (
                  <li key={`${playerId}-${index}`}>
                    <span>{index + 1}位</span>
                    <strong>{playerNames.get(playerId) ?? playerId}</strong>
                  </li>
                ))}
              </ol>
            </>
          )}
          <PreviewAction page="tournament-history" label="大会履歴を詳しく見る" onNavigate={onNavigate} />
        </article>

        <article className="home-feature-card home-feature-card--statistics">
          <header><small>CUMULATIVE STATS</small><h3>統計</h3></header>
          <div className="home-feature-statistics-grid">
            <section>
              <h4>累計 採用上位パーツ</h4>
              <StatisticsRows
                rows={adoptedParts.map((row) => ({
                  key: row.key,
                  name: row.name,
                  value: formatPercentValue(row.adoptionRate),
                }))}
              />
            </section>
            <section>
              <h4>ブレード × ビット 勝率</h4>
              <StatisticsRows
                rows={bladeBitWinRates.map((row) => ({
                  key: row.key,
                  name: row.name,
                  value: formatPercentValue(row["win-rate"]),
                }))}
              />
            </section>
          </div>
          <PreviewAction page="statistics" label="統計を詳しく見る" onNavigate={onNavigate} />
        </article>

        <article className="home-feature-card home-feature-card--tools">
          <header><small>TOOLS</small><h3>大会運営ツール</h3></header>
          <p className="home-feature-card__lead">ログインなしで空の総当たり表を作成・印刷できます。</p>
          <RoundRobinSample />
          <PreviewAction page="tools" label="総当たり表の作成はこちら" onNavigate={onNavigate} />
        </article>

        <article className="home-feature-card home-feature-card--mypage">
          <header><small>MY PAGE</small><h3>入賞者マイページ</h3></header>
          <p className="home-feature-card__lead">
            大会入賞者向けのログイン画面。
          </p>
          <PreviewAction page="personal-results" label="入賞者ログインはこちらから" onNavigate={onNavigate} />
        </article>
      </div>
    </section>
  );
}
