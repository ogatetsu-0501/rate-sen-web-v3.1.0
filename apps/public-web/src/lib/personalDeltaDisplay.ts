/** 個人戦績・統計の差分表示。欠損と増減なしには色を付けない。 */
export function personalDeltaClass(value: number | null): string {
  if (value === null) return "";
  if (value > 0) return "personal-value--up";
  if (value < 0) return "personal-value--down";
  return "";
}
