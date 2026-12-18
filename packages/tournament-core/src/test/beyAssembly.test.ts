import { describe, expect, it, vi } from "vitest";
import { STATISTICS_PART_TYPE_IDS as T } from "@shared/constants";
import type { PartEntry } from "@shared/types";
import {
  canAddPartToBey,
  COMPLETE_BEY_TYPE_SETS,
  isCompatibleBeyAssembly,
  isCompleteBeyAssembly,
} from "../beyAssembly";

const names = [
  T.lockChip, T.mainBlade, T.assistBlade, T.overBlade, T.metalBlade,
  T.blade, T.ratchetBlade, T.ratchet, T.ratchetBit, T.bit,
];
const parts: PartEntry[] = names.map((typeId) => ({
  "part-id": typeId,
  "type-id": typeId,
  "part-name-id": "0001",
  name: typeId,
  enabled: true,
}));

function bey(...types: string[]) {
  return { parts: types };
}

describe("ブレード・ラチェット・ビットの共通構成ルール", () => {
  it("4種のブレードセットと3種のラチェット/2種のビットから7つの完成形を導く", () => {
    expect(COMPLETE_BEY_TYPE_SETS).toHaveLength(7);
    for (const typeIds of COMPLETE_BEY_TYPE_SETS) {
      expect(isCompleteBeyAssembly(bey(...typeIds), parts)).toBe(true);
    }
  });

  it("ロックチップにはメインまたはオーバー系だけが共存できる", () => {
    expect(canAddPartToBey(bey(T.lockChip), parts[5], parts)).toBe(false);
    expect(canAddPartToBey(bey(T.lockChip), parts[6], parts)).toBe(false);
    expect(canAddPartToBey(bey(T.lockChip), parts[1], parts)).toBe(true);
    expect(canAddPartToBey(bey(T.lockChip), parts[3], parts)).toBe(true);
    expect(canAddPartToBey(bey(T.overBlade), parts[1], parts)).toBe(false);
    expect(canAddPartToBey(bey(T.overBlade), parts[4], parts)).toBe(true);
  });

  it("ラチェット一体型ブレードは通常ビットとだけ組み合わせる", () => {
    expect(isCompleteBeyAssembly(bey(T.ratchetBlade, T.bit), parts)).toBe(true);
    expect(isCompatibleBeyAssembly(bey(T.ratchetBlade, T.ratchet), parts)).toBe(false);
    expect(isCompatibleBeyAssembly(bey(T.ratchetBlade, T.ratchetBit), parts)).toBe(false);
    expect(isCompatibleBeyAssembly(bey(T.ratchetBlade, T.blade), parts)).toBe(false);
  });

  it("ラチェット一体型ビットは通常ラチェットと通常ビットに重ねられない", () => {
    expect(isCompleteBeyAssembly(bey(T.blade, T.ratchetBit), parts)).toBe(true);
    expect(isCompatibleBeyAssembly(bey(T.ratchetBit, T.ratchet), parts)).toBe(false);
    expect(isCompatibleBeyAssembly(bey(T.ratchetBit, T.bit), parts)).toBe(false);
  });

  it("パーツが途中の状態は選択可能だが完成扱いにはしない", () => {
    const partial = bey(T.lockChip, T.overBlade);
    expect(isCompatibleBeyAssembly(partial, parts)).toBe(true);
    expect(isCompleteBeyAssembly(partial, parts)).toBe(false);
    expect(isCompatibleBeyAssembly(bey(T.blade, T.blade), parts)).toBe(false);
    expect(isCompatibleBeyAssembly(bey("invalid-part"), parts)).toBe(false);
  });
});


it("完成判定は同じパーツ一覧を一度だけ索引化する", () => {
  const fixture = [...parts];
  const builds = vi.spyOn(fixture, "map");
  expect(isCompleteBeyAssembly(bey(T.blade, T.ratchet, T.bit), fixture)).toBe(true);
  expect(builds).toHaveBeenCalledTimes(1);
  builds.mockRestore();
});
