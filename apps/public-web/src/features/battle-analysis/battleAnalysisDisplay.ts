import type { BeyDefinition, PartsData } from "@shared/types";
import type { BattleSide } from "./types";

export const SIDE_LABELS: Record<BattleSide, string> = { left: "左ベイ", right: "右ベイ" };

export function beyLabel(bey: BeyDefinition, parts: PartsData): string {
  const names = new Map(parts.parts.map((part) => [part["part-id"], part.name]));
  return bey.parts.map((id) => names.get(id) ?? id).join(" / ");
}

export function percentage(value: number | null): string {
  if (value === null) {
    return "—";
  }
  return `${value.toFixed(1)}%`;
}

export function signedDifference(value: number | null): string {
  if (value === null) {
    return "—";
  }
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(1)}pt`;
}
