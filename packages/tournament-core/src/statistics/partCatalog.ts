import { STATISTICS_PART_TYPE_IDS } from "@shared/constants";
import type { PartsData, PartEntry } from "@shared/types";

export const BIT_TYPE_IDS = new Set<string>([
  STATISTICS_PART_TYPE_IDS.bit,
  STATISTICS_PART_TYPE_IDS.ratchetBit,
]);

function categoryOrder(partsData: PartsData): Map<string, number> {
  return new Map(partsData.categories.map((category) => [
    category["type-id"],
    category["sort-order"],
  ]));
}

export function categorySortOrder(partsData: PartsData, typeIds: string[]): number {
  const order = categoryOrder(partsData);
  return Math.min(...typeIds.map((typeId) => order.get(typeId) ?? Number.MAX_SAFE_INTEGER));
}

export function sortParts(partsData: PartsData, parts: PartEntry[]): PartEntry[] {
  const order = categoryOrder(partsData);
  return [...parts].sort((left, right) => {
    const leftOrder = order.get(left["type-id"]) ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = order.get(right["type-id"]) ?? Number.MAX_SAFE_INTEGER;
    return leftOrder - rightOrder || left.name.localeCompare(right.name, "ja") || left["part-id"].localeCompare(right["part-id"]);
  });
}

/** 大会別入力を結合します。試合を再走査することなく月別・累計を集計できます。 */
