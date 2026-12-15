import { PublicNoticeItems } from "@public/components/PublicNoticeItems";
import { PAGE_LABELS } from "@public/constants";
import { sortNotices } from "@shared/notices";
import type { NewsViewProps } from "./types";

/** 管理画面から公開されたお知らせを新しい順にすべて表示します。 */
export function NewsView({ notices }: NewsViewProps) {
  const sortedNotices = sortNotices(notices);

  return (
    <section className="content-section news-page" aria-labelledby="news-page-title">
      <header className="page-hero page-hero--compact">
        <p className="eyebrow">NEWS / INFORMATION</p>
        <h1 id="news-page-title">{PAGE_LABELS.news}</h1>
        <p>BEYRateからのお知らせ、大会開催情報などを掲載します。</p>
      </header>

      <div className="news-list news-list--all">
        <PublicNoticeItems notices={sortedNotices} />
      </div>
    </section>
  );
}
