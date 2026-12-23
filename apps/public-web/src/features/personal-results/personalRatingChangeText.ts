export function ratingChangeText(value: number | null): string {
  if (value === null) {
    return "—";
  }
  if (value > 0) {
    return `+${value}`;
  }
  if (value < 0) {
    return `${value}`;
  }
  return "±0";
}
