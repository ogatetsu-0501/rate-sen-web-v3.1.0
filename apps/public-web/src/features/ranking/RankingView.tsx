import { competitionRanking, RANKING_PODIUM_LIMIT } from "@public/lib/competitionRanking";
import { EMPTY_RANKING_MESSAGE, PAGE_LABELS } from "@public/constants";
import { memo } from "react";
import type { ReactElement } from "react";
import type { RankingViewProps } from "./types";

function RatingChange({ value }: { value: number | null }) {
  if (value === null) {
    return <span className="rating-change rating-change--neutral" title="大会詳細を取得できませんでした">未取得</span>;
  }
  let symbol = "—";
  let className = "rating-change rating-change--neutral";
  if (value > 0) {
    symbol = `↑ +${value}`;
    className = "rating-change rating-change--up";
  } else if (value < 0) {
    symbol = `↓ ${value}`;
    className = "rating-change rating-change--down";
  }
  return <span className={className}>{symbol}</span>;
}

/** rating-state.jsonを正本として組み立てた最新ランキングを表示します。 */
export const RankingView = memo(function RankingView({ ranking, playerNames }: RankingViewProps) {
  const podium: ReactElement[] = [];
  const rows: ReactElement[] = [];
  let hasUnavailableChange = false;
  for (const [entry, rank] of competitionRanking(ranking)) {
    const playerId = entry["player-id"];
    const playerName = playerNames.get(playerId) ?? playerId;
    const change = entry["rating-change"];
    if (change === null) hasUnavailableChange = true;

    if (podium.length < RANKING_PODIUM_LIMIT) {
      podium.push(
        <article className={`podium-card podium-card--${rank}`} key={playerId}>
          <span className="podium-rank">{rank}</span>
          <div><p className="podium-name">{playerName}</p><p className="podium-rating">{entry.rating}</p></div>
          <RatingChange value={change} />
        </article>,
      );
    }
    rows.push(
      <tr key={playerId}>
        <td><span className="rank-number">{rank}</span></td>
        <th scope="row">{playerName}</th>
        <td className="rating-number">{entry.rating}</td>
        <td><RatingChange value={change} /></td>
      </tr>,
    );
  }
  return (
    <section className="page-section" aria-labelledby="ranking-title">
      <header className="page-heading">
        <div>
          <p className="eyebrow">CURRENT STANDINGS</p>
          <h1 id="ranking-title" className="ranking-title">
            <span>レート</span>
            <br className="ranking-title__mobile-break" />
            <span>{PAGE_LABELS.ranking}</span>
          </h1>
        </div>
        <p className="page-lead">大会結果をもとに算出した現在のレート順位です。</p>
      </header>

      {hasUnavailableChange && (
        <p className="page-lead" role="status">最新大会の前回比を取得できませんでした。レートと順位は表示しています。</p>
      )}

      {podium.length > 0 && (
        <div className="podium-grid" aria-label={`上位${RANKING_PODIUM_LIMIT}名`}>
          {podium}
        </div>
      )}

      <div className="data-panel">
        {rows.length === 0 ? <div className="empty-state"><p>{EMPTY_RANKING_MESSAGE}</p></div> : (
          <div className="table-scroll">
            <table className="ranking-table">
              <thead><tr><th>順位</th><th>選手</th><th>レート</th><th>前回比</th></tr></thead>
              <tbody>{rows}</tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
});
