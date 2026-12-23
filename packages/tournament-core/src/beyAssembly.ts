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

function indexBeyParts(parts: readonly PartEntry[]): ReadonlyMap<string, PartEntry> {
  return new Map(parts.map((part) => [part["part-id"], part]));
}

function fitsAssembly(
  bey: BeyDefinition, byId: ReadonlyMap<string, PartEntry>, requireComplete: boolean,
): boolean {
  const selectedTypes = new Set<string>();
  for (const id of bey.parts) {
    const type = byId.get(id)?.["type-id"];
    if (!type || selectedTypes.has(type)) return false;
    selectedTypes.add(type);
  }
  return COMPLETE_BEY_TYPE_SETS.some((types) => {
    if (requireComplete && types.length !== selectedTypes.size) return false;
    for (const type of selectedTypes) {
      if (!types.includes(type)) return false;
    }
    return true;
  });
}

/** 一部だけ選択した状態でも、いずれかの完成構成へ到達できるか調べます。 */
export function isCompatibleBeyAssembly(bey: BeyDefinition, parts: readonly PartEntry[]): boolean {
  return fitsAssembly(bey, indexBeyParts(parts), false);
}

/** ブレード・ラチェット・ビットの役割が重複なく完成したか確認します。 */
export function isCompleteBeyAssembly(bey: BeyDefinition, parts: readonly PartEntry[]): boolean {
  return fitsAssembly(bey, indexBeyParts(parts), true);
}

function canUsePart(bey: BeyDefinition, candidate: PartEntry): boolean {
  return !!candidate.enabled && !bey.parts.includes(candidate["part-id"]);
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
  return canUsePart(bey, candidate)
    && fitsAssembly({ parts: [...bey.parts, candidate["part-id"]] }, indexBeyParts(parts), false);
}

/** 同じパーツ一覧で何度も判定する画面向け。パーツ一覧が変われば作り直します。 */
export function createBeyAssemblyChecker(parts: readonly PartEntry[]) {
  const byId = indexBeyParts(parts);
  return {
    partById: (partId: string) => byId.get(partId),
    isComplete: (bey: BeyDefinition) => fitsAssembly(bey, byId, true),
    canAdd: (bey: BeyDefinition, candidate: PartEntry) => canUsePart(bey, candidate)
      && fitsAssembly({ parts: [...bey.parts, candidate["part-id"]] }, byId, false),
  };
}
