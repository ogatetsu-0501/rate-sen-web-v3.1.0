import { memo } from "react";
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

/** 同レートは同順位とし、その人数分だけ次の順位を繰り下げます。 */
function buildCompetitionRanking(ranking: RankingViewProps["ranking"]) {
  let previousRating: number | null = null;
  let previousRank = 0;

  return ranking.map((entry, index) => {
    const rank = previousRating === entry.rating ? previousRank : index + 1;
    previousRating = entry.rating;
    previousRank = rank;
    return { ...entry, rank };
  });
}

/** rating-state.jsonを正本として組み立てた最新ランキングを表示します。 */
export const RankingView = memo(function RankingView({ ranking, playerNames }: RankingViewProps) {
  const entries = buildCompetitionRanking(ranking);
  const podium = entries.slice(0, 3);
  return (
    <section className="page-section" aria-labelledby="ranking-title">
      <header className="page-heading">
        <div>
          <p className="eyebrow">CURRENT STANDINGS</p>
          <h1 id="ranking-title" className="ranking-title">
            <span>レート</span>
            <br className="ranking-title__mobile-break" />
            <span>ランキング</span>
          </h1>
        </div>
        <p className="page-lead">大会結果をもとに算出した現在のレート順位です。</p>
      </header>

      {entries.some(entry => entry["rating-change"] === null) && (
        <p className="page-lead" role="status">最新大会の前回比を取得できませんでした。レートと順位は表示しています。</p>
      )}

      {!!podium.length && (
        <div className="podium-grid" aria-label="上位3名">
          {podium.map((entry) => (
            <article className={`podium-card podium-card--${entry.rank}`} key={entry["player-id"]}>
              <span className="podium-rank">{entry.rank}</span>
              <div><p className="podium-name">{playerNames.get(entry["player-id"]) ?? entry["player-id"]}</p><p className="podium-rating">{entry.rating}</p></div>
              <RatingChange value={entry["rating-change"]} />
            </article>
          ))}
        </div>
      )}

      <div className="data-panel">
        {!entries.length ? <div className="empty-state"><p>ランキングデータはまだありません。</p></div> : (
          <div className="table-scroll">
            <table className="ranking-table">
              <thead><tr><th>順位</th><th>選手</th><th>レート</th><th>前回比</th></tr></thead>
              <tbody>{entries.map((entry) => (
                <tr key={entry["player-id"]}>
                  <td><span className="rank-number">{entry.rank}</span></td>
                  <th scope="row">{playerNames.get(entry["player-id"]) ?? entry["player-id"]}</th>
                  <td className="rating-number">{entry.rating}</td>
                  <td><RatingChange value={entry["rating-change"]} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
});
