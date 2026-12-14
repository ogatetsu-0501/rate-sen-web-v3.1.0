import { formatDateWithSlashes } from "@shared/date";
import type { NoticeEntry } from "@shared/types";

/** 公開トップと一覧で同じお知らせ行を表示します。表示件数と順序は呼び出し側が決めます。 */
export function PublicNoticeItems({ notices }: { notices: readonly NoticeEntry[] }) {
  if (!notices.length) return <p className="empty-state">お知らせはまだありません。</p>;
  return notices.map(notice => (
    <article className="news-item" key={notice["notice-id"]}>
      <time dateTime={notice["published-on"]}>{formatDateWithSlashes(notice["published-on"])}</time>
      {notice.url ? (
        <a href={notice.url} target="_blank" rel="noreferrer">
          <strong>{notice.title}</strong>
          <span aria-hidden="true">↗</span>
        </a>
      ) : (
        <strong>{notice.title}</strong>
      )}
    </article>
  ));
}
