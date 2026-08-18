/** ISO日時を生成し、保存データの時刻表現を統一します。 */
export function currentTimestamp(): string {
  return new Date().toISOString();
}

/** YYYY-MM-DDを日本語の短い日付へ整形します。 */
export function formatHeldOn(value: string): string {
  if (!value) {
    return "";
  }
  const [year, month, day] = value.split("-");
  return `${year}/${month}/${day}`;
}
