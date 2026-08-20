import type { NoticeEntry, NoticesData } from "./types";

/** お知らせは公開日が新しい順、同日の場合は更新日時が新しい順で表示します。 */
export function sortNotices(notices: NoticeEntry[]): NoticeEntry[] {
  return [...notices].sort((left, right) => {
    return right["published-on"].localeCompare(left["published-on"])
      || right["updated-at"].localeCompare(left["updated-at"])
      || left["notice-id"].localeCompare(right["notice-id"]);
  });
}

/** Hostingへ公開するお知らせJSONを生成します。 */
export function buildNoticesData(notices: NoticeEntry[]): NoticesData {
  const sorted = sortNotices(notices);
  return {
    version: 1,
    "generated-at": sorted.map((notice) => notice["updated-at"]).sort().at(-1) ?? "",
    notices: sorted,
  };
}
