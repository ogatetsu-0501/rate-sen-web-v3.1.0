export function percent(value: number | null): string {
  return value === null ? "—" : `${value.toFixed(1)}%`;
}

export function signedPercent(value: number | null): string {
  if (value === null) {
    return "—";
  }
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}pt`;
}
