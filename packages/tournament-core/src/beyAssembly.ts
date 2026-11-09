import { STATISTICS_PART_TYPE_IDS } from "@shared/constants";
import type { BeyDefinition, PartEntry } from "@shared/types";

/**
 * 完成するベイの種類の組み合わせ。
 * RaBlは「ブレード＋ラチェット」、RaBiは「ラチェット＋ビット」を同時に満たします。
 * ブレードのセット同士は混ぜられず、ラチェットの役割も重複できません。
 */
const T = STATISTICS_PART_TYPE_IDS;
export const COMPLETE_BEY_TYPE_SETS: readonly (readonly string[])[] = [
  [T.lockChip, T.mainBlade, T.assistBlade, T.ratchet, T.bit],
  [T.lockChip, T.mainBlade, T.assistBlade, T.ratchetBit],
  [T.lockChip, T.overBlade, T.metalBlade, T.assistBlade, T.ratchet, T.bit],
  [T.lockChip, T.overBlade, T.metalBlade, T.assistBlade, T.ratchetBit],
  [T.blade, T.ratchet, T.bit],
  [T.blade, T.ratchetBit],
  [T.ratchetBlade, T.bit],
];

/** 一部だけ選択した状態でも、いずれかの完成構成へ到達できるか調べます。 */
export function isCompatibleBeyAssembly(bey: BeyDefinition, parts: readonly PartEntry[]): boolean {
  const partsById = new Map(parts.map((part) => [part["part-id"], part]));
  const selected = bey.parts.map((id) => partsById.get(id));
  const hasUnknownPart = selected.some((part) => !part);
  if (hasUnknownPart) {
    return false;
  }

  const typeIds = selected.map((part) => part?.["type-id"] ?? "");
  const hasDuplicateType = new Set(typeIds).size !== typeIds.length;
  if (hasDuplicateType) {
    return false;
  }

  return COMPLETE_BEY_TYPE_SETS.some((types) => {
    return typeIds.every((typeId) => types.includes(typeId));
  });
}

/** ブレード・ラチェット・ビットの役割が重複なく完成したか確認します。 */
export function isCompleteBeyAssembly(bey: BeyDefinition, parts: readonly PartEntry[]): boolean {
  const isCompatible = isCompatibleBeyAssembly(bey, parts);
  if (!isCompatible) {
    return false;
  }

  const partsById = new Map(parts.map((part) => [part["part-id"], part]));
  const selectedTypes = new Set(bey.parts.map((id) => partsById.get(id)?.["type-id"]));
  return COMPLETE_BEY_TYPE_SETS.some((types) => {
    const isSameSize = types.length === selectedTypes.size;
    return isSameSize && types.every((typeId) => selectedTypes.has(typeId));
  });
}

/**
 * 選択したパーツと両立する候補だけを表示・登録します。
 * 入力順には依存せず、例えばロックチップ選択後は通常ブレードを候補から除外します。
 */
export function canAddPartToBey(
  bey: BeyDefinition,
  candidate: PartEntry,
  parts: readonly PartEntry[],
): boolean {
  if (!candidate.enabled || bey.parts.includes(candidate["part-id"])) {
    return false;
  }
  return isCompatibleBeyAssembly(
    { parts: [...bey.parts, candidate["part-id"]] },
    parts,
  );
}
