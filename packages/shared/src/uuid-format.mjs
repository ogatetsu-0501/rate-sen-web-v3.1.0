const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

/** 大文字と小文字を区別しないUUIDの形だけを確認します。
 * @param {string} value
 */
export function hasStandardUuid(value) {
  return UUID.test(value);
}
