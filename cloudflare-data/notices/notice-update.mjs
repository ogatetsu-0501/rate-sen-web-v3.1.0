import { PublicationRequestError } from "../publication/publication-errors.mjs";

export const NOTICE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const NOTICE_FIELDS = ["published-on", "title", "url"];
const MAX_NOTICE_TITLE_LENGTH = 20_000;
const MAX_NOTICE_LINK_LENGTH = 4_000;

/** 日付とリンクを検証し、公開可能な項目だけを取り出します。 */
function normalizeNotice(value, id, existing, timestamp) {
  const hasFields = !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === NOTICE_FIELDS.length
    && NOTICE_FIELDS.every(field => typeof value[field] === "string");
  if (!hasFields) throw new PublicationRequestError("お知らせの入力形式が不正です。");
  const date = value["published-on"];
  const title = value.title.trim();
  const url = value.url.trim();
  const parsedDate = new Date(date);
  const isValidDate = /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === date;
  const hasValidTitle = !!title && title.length <= MAX_NOTICE_TITLE_LENGTH;
  const hasValidLinkLength = url.length <= MAX_NOTICE_LINK_LENGTH;
  if (!(isValidDate && hasValidTitle && hasValidLinkLength)) {
    throw new PublicationRequestError("掲載日・本文・リンクを確認してください。");
  }
  if (url) {
    let protocol;
    try { protocol = new URL(url).protocol; } catch {
      throw new PublicationRequestError("お知らせのリンクが不正です。");
    }
    if (!["http:", "https:"].includes(protocol)) throw new PublicationRequestError("お知らせのリンクが不正です。");
  }
  return {
    "notice-id": id, "published-on": date, title, url,
    "created-at": existing?.["created-at"] ?? timestamp,
    "updated-at": timestamp,
  };
}

/** R2旧経路とStatic Assets新経路で、お知らせ1件の検証・更新を共通化します。 */
export function updateNoticeDocument(previous, id, notice, timestamp) {
  if (!Array.isArray(previous?.notices) || typeof id !== "string" || !NOTICE_ID_PATTERN.test(id)) {
    throw new PublicationRequestError("お知らせ一覧またはIDが不正です。");
  }
  const matches = previous.notices.filter(item => item["notice-id"] === id);
  if (matches.length > 1) throw new PublicationRequestError("お知らせIDが重複しています。", 503);
  const existing = matches.at(0);
  if (notice === null && !existing) throw new PublicationRequestError("削除対象のお知らせが見つかりません。", 404);

  const notices = previous.notices.filter(item => item["notice-id"] !== id);
  if (notice !== null) notices.push(normalizeNotice(notice, id, existing, timestamp));
  notices.sort((left, right) => right["published-on"].localeCompare(left["published-on"])
    || right["updated-at"].localeCompare(left["updated-at"])
    || left["notice-id"].localeCompare(right["notice-id"]));

  return { version: 1, "generated-at": timestamp, notices };
}
