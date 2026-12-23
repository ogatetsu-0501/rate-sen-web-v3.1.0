import type { PartEntry } from "@shared/types";

export const ALL_PART_TYPES = "all-parts";

/** 表示する候補と追加時の候補を同じ順番・条件で絞る。 */
export function compatibleBattlePartOptions(
  parts: readonly PartEntry[],
  categoryId: string,
  isCompatible: (part: PartEntry) => boolean,
): PartEntry[] {
  return parts.filter(part =>
    part.enabled && (categoryId === ALL_PART_TYPES || part["type-id"] === categoryId) && isCompatible(part),
  );
}
