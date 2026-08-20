import { sortNotices } from "@shared/notices";
import type { NewsViewProps } from "./types";

function displayDate(value: string): string {
  return value.replaceAll("-", "/");
}

/** 管理画面から公開されたお知らせを新しい順にすべて表示します。 */
export function NewsView({ notices }: NewsViewProps) {
  const sortedNotices = sortNotices(notices);

  return (
    <section className="content-section news-page" aria-labelledby="news-page-title">
      <header className="page-hero page-hero--compact">
        <p className="eyebrow">NEWS / INFORMATION</p>
        <h1 id="news-page-title">お知らせ</h1>
        <p>BEYRateからのお知らせ、大会開催情報などを掲載します。</p>
      </header>

      <div className="news-list news-list--all">
        {!sortedNotices.length && <p className="empty-state">お知らせはまだありません。</p>}
        {sortedNotices.map((notice) => (
          <article className="news-item" key={notice["notice-id"]}>
            <time dateTime={notice["published-on"]}>{displayDate(notice["published-on"])}</time>
            {notice.url ? (
              <a href={notice.url} target="_blank" rel="noreferrer">
                <strong>{notice.title}</strong>
                <span aria-hidden="true">↗</span>
              </a>
            ) : (
              <strong>{notice.title}</strong>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
