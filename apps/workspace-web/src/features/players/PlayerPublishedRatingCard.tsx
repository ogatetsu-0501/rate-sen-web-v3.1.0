import { formatDateWithSlashes } from "@shared/date";
import type { RatingState } from "@shared/types";

interface PlayerPublishedRatingCardProps {
  publishedRating: RatingState | undefined;
  publishedRank: number | undefined;
}

// リセット後の未設定と空の日付は、公開レート自体がない場合とは区別して表示する。
function lastParticipationLabel(date: string | null | undefined): string {
  if (date === undefined || date === null || date === "") return "—";
  return formatDateWithSlashes(date);
}

export function PlayerPublishedRatingCard({ publishedRating, publishedRank }: PlayerPublishedRatingCardProps) {
  return (
    <section className="player-rating-card" aria-labelledby="player-rating-title">
      <div className="player-rating-card__heading">
        <div>
          <span className="field-label" id="player-rating-title">公開中レート</span>
        </div>
        {!!publishedRank && <span className="status-chip">#{publishedRank}</span>}
      </div>
      {publishedRating ? (
        <dl className="player-rating-grid">
          <div><dt>レート</dt><dd>{publishedRating.rating.toFixed(1)}</dd></div>
          <div><dt>RD</dt><dd>{publishedRating.deviation.toFixed(1)}</dd></div>
          <div><dt>Volatility</dt><dd>{publishedRating.volatility.toFixed(4)}</dd></div>
          <div><dt>最終参加日</dt><dd className="player-rating-date">{lastParticipationLabel(publishedRating["last-participated-on"])}</dd></div>
        </dl>
      ) : (
        <p className="field-note">この選手の公開レート情報はありません。</p>
      )}
    </section>
  );
}
