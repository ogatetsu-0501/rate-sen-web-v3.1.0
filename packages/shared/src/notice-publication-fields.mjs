export const MAX_NOTICE_TITLE_LENGTH = 20_000;
export const MAX_NOTICE_LINK_LENGTH = 4_000;

/**
 * 日付がJavaScriptの自動補正で別の日に変わらないことを確認します。
 * @param {string} date
 * @returns {boolean}
 */
export function isNoticePublicationDate(date) {
  const parsed = new Date(date);
  return /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

/**
 * 任意リンクは空欄かHTTP(S)に限ります。前後空白は呼出側で除去します。
 * @param {string} link
 * @returns {boolean}
 */
export function isOptionalNoticeLink(link) {
  if (!link) return true;
  try {
    const protocol = new URL(link).protocol;
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}
