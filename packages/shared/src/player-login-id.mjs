/** 保存前に前後を整えたログインID。空欄は、未発行の設定で許容されます。
 * @param {string} value
 */
export function isPlayerLoginIdFormat(value) {
  return value.trim() === value && !value.includes("@") && value.length <= 128;
}
