/**
 * 初期状態を表す0を許す保存・表示用の公開版番号。
 * @param {unknown} value
 * @returns {value is number}
 */
export function isNonNegativePublicationRevision(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/**
 * 確定済み公開版だけを参照する処理では、初期状態の0を受け付けません。
 * @param {unknown} value
 * @returns {value is number}
 */
export function isPublishedRevisionNumber(value) {
  return isNonNegativePublicationRevision(value) && value >= 1;
}
