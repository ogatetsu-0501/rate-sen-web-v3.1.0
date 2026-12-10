/** 既にパーセント単位の値を小数1桁で表示します。比率の換算はしません。 */
export function formatPercentValue(value: number | null): string {
  return value === null ? "—" : `${value.toFixed(1)}%`;
}

/** ポイント差はゼロと欠損を区別し、正のときだけ符号を付けます。 */
export function formatSignedPoints(value: number | null): string {
  if (value === null) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(1)}pt`;
}
