import type {
  PublicStatisticsData,
  PublicTournamentIndexEntry,
  StatisticsMetricEntry,
} from "@shared/types";
import type { DerivedRankingEntry } from "@public/lib/publicData";
import type { PageKey } from "@public/features/navigation/types";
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

function rate(value: number | null): string {
  return value === null ? "—" : `${value.toFixed(1)}%`;
}

function competitionRanks(entries: DerivedRankingEntry[]) {
  let previousRating: number | null = null;
  let previousRank = 0;
  return entries.map((entry, index) => {
    const rank = previousRating === entry.rating ? previousRank : index + 1;
    previousRating = entry.rating;
    previousRank = rank;
    return { ...entry, rank };
  });
}

function topAdoptedParts(statistics: PublicStatisticsData) {
  const cumulative = statistics.cumulative;
  if (!cumulative) {
    return [];
  }
  return cumulative.parts
    .flatMap((section) => section.rows.map((row) => ({ section: section.label, row })))
    .sort((left, right) => {
      return right.row["adoption-rate"] - left.row["adoption-rate"]
        || (right.row["win-rate"] ?? -1) - (left.row["win-rate"] ?? -1)
        || left.row.name.localeCompare(right.row.name, "ja");
    })
    .slice(0, 3);
}

function topBladeBitWinRates(statistics: PublicStatisticsData) {
  const group = statistics.cumulative?.customs.find((custom) => custom.type === "blade-bit");
  if (!group) {
    return [];
  }
  return [...group.ranking]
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

function StatisticsRows({ rows, valueOf }: {
  rows: Array<{ name: string; meta?: string; row: StatisticsMetricEntry }>;
  valueOf: (row: StatisticsMetricEntry) => string;
}) {
  if (!rows.length) {
    return <p className="home-feature-card__empty">まだ集計データがありません。</p>;
  }
  return (
    <ol className="home-feature-ranking-list">
      {rows.map((item, index) => (
        <li key={`${item.row.key}-${index}`}>
          <span>{index + 1}</span>
          <div>
            <strong>{item.name}</strong>
            {!!item.meta && <small>{item.meta}</small>}
          </div>
          <b>{valueOf(item.row)}</b>
        </li>
      ))}
    </ol>
  );
}

function RoundRobinSample() {
  return (
    <div className="home-round-robin-preview" aria-label="8人6戦総当たり表サンプル">
      <div className="home-round-robin-preview__caption">
        <strong>8人 / 1人6試合</strong>
        <span>斜線 = 対戦なし</span>
      </div>
      <div className="home-round-robin-preview__scroll">
        <table>
          <thead>
            <tr>
              <th aria-label="参加者" />
              {SAMPLE_LABELS.map((label) => <th key={label}>{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {SAMPLE_LABELS.map((rowLabel) => (
              <tr key={rowLabel}>
                <th>{rowLabel}</th>
                {SAMPLE_LABELS.map((columnLabel) => {
                  const disabled = rowLabel === columnLabel
                    || SAMPLE_OMITTED_MATCHUPS.has(pairKey(rowLabel, columnLabel));
                  return (
                    <td className={disabled ? "home-round-robin-preview__disabled" : undefined} key={columnLabel}>
                      {disabled && (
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
  const podium = competitionRanks(ranking).slice(0, 3);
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
            <p className="home-feature-card__empty">ランキングデータはまだありません。</p>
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
          <header><small>RECENT RESULT</small><h3>大会履歴</h3></header>
          {!latestTournament ? (
            <p className="home-feature-card__empty">確定済み大会はまだありません。</p>
          ) : (
            <>
              <div className="home-feature-tournament-title">
                <strong>{latestTournament["tournament-name"]}</strong>
                <span>{latestTournament["held-on"].replaceAll("-", "/")}</span>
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
                rows={adoptedParts.map(({ section, row }) => ({ name: row.name, meta: section, row }))}
                valueOf={(row) => rate(row["adoption-rate"])}
              />
            </section>
            <section>
              <h4>ブレード × ビット 勝率</h4>
              <StatisticsRows
                rows={bladeBitWinRates.map((row) => ({ name: row.name, row }))}
                valueOf={(row) => rate(row["win-rate"])}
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
            大会入賞者向けのログイン画面へ、トップページから直接入れます。
          </p>
          <PreviewAction page="personal-results" label="入賞者ログインはこちらから" onNavigate={onNavigate} />
        </article>
      </div>
    </section>
  );
}
