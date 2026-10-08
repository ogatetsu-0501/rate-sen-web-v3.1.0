import { SPECIAL_LOCK_CHIP_NAMES, STATISTICS_PART_TYPE_IDS } from "@shared/constants";
import type {
  BeyDefinition,
  PartCategory,
  PartEntry,
  PartsData,
} from "@shared/types";

const INITIAL_CATEGORIES: PartCategory[] = [
  { "type-id": "Lo", name: "ロックチップ", "sort-order": 1, enabled: true, "next-part-number": 2 },
  { "type-id": "OvBl", name: "オーバーブレード", "sort-order": 2, enabled: true, "next-part-number": 2 },
  { "type-id": "MeBl", name: "メタルブレード", "sort-order": 3, enabled: true, "next-part-number": 2 },
  { "type-id": "MaBl", name: "メインブレード", "sort-order": 4, enabled: true, "next-part-number": 2 },
  { "type-id": "AsBl", name: "アシストブレード", "sort-order": 5, enabled: true, "next-part-number": 2 },
  { "type-id": "Bl", name: "ブレード", "sort-order": 6, enabled: true, "next-part-number": 2 },
  { "type-id": "RaBl", name: "ラチェット一体型ブレード", "sort-order": 7, enabled: true, "next-part-number": 2 },
  { "type-id": "Ra", name: "ラチェット", "sort-order": 8, enabled: true, "next-part-number": 2 },
  { "type-id": "RaBi", name: "ラチェット一体型ビット", "sort-order": 9, enabled: true, "next-part-number": 2 },
  { "type-id": "Bi", name: "ビット", "sort-order": 10, enabled: true, "next-part-number": 2 },
];

const INITIAL_PARTS: PartEntry[] = [
  { "part-id": "Lo-0001", "type-id": "Lo", "part-name-id": "0001", name: "ワルキューレ", enabled: true },
  { "part-id": "OvBl-0001", "type-id": "OvBl", "part-name-id": "0001", name: "P(ピーク)", enabled: true },
  { "part-id": "MeBl-0001", "type-id": "MeBl", "part-name-id": "0001", name: "フォートレス", enabled: true },
  { "part-id": "MaBl-0001", "type-id": "MaBl", "part-name-id": "0001", name: "ブラスト", enabled: true },
  { "part-id": "AsBl-0001", "type-id": "AsBl", "part-name-id": "0001", name: "W(ウィール)", enabled: true },
  { "part-id": "Bl-0001", "type-id": "Bl", "part-name-id": "0001", name: "ウィザードロッド", enabled: true },
  { "part-id": "RaBl-0001", "type-id": "RaBl", "part-name-id": "0001", name: "バレットグリフォン", enabled: true },
  { "part-id": "Ra-0001", "type-id": "Ra", "part-name-id": "0001", name: "1-60", enabled: true },
  { "part-id": "RaBi-0001", "type-id": "RaBi", "part-name-id": "0001", name: "Tr(ターボ)", enabled: true },
  { "part-id": "Bi-0001", "type-id": "Bi", "part-name-id": "0001", name: "FB(フリーボール)", enabled: true },
];

/** 初回起動時に使うパーツマスターを返します。 */
export function createInitialPartsData(updatedAt = ""): PartsData {
  return {
    version: 1,
    "updated-at": updatedAt,
    categories: INITIAL_CATEGORIES.map((category) => ({ ...category })),
    parts: INITIAL_PARTS.map((part) => ({ ...part })),
  };
}

/** 種類ID内で最大の採番値を探し、欠番を再利用せず次のIDを返します。 */
export function nextPartNameId(
  categories: PartCategory[],
  parts: PartEntry[],
  typeId: string,
): string {
  const largestExistingNumber = parts
    .filter((part) => part["type-id"] === typeId)
    .reduce((largest, part) => {
      const numericId = Number.parseInt(part["part-name-id"], 10);
      return Number.isNaN(numericId) ? largest : Math.max(largest, numericId);
    }, 0);
  const category = categories.find((candidate) => candidate["type-id"] === typeId);
  const nextNumber = Math.max(
    category?.["next-part-number"] ?? largestExistingNumber + 1,
    largestExistingNumber + 1,
  );
  return String(nextNumber).padStart(4, "0");
}

/** パーツ追加時の種類名・種類ID・パーツ名の衝突を検証します。 */
export function validatePartRegistration(
  categories: PartCategory[],
  parts: PartEntry[],
  categoryName: string,
  typeId: string,
  partName: string,
): void {
  const trimmedCategoryName = categoryName.trim();
  const trimmedTypeId = typeId.trim();
  const trimmedPartName = partName.trim();
  if (!trimmedCategoryName || !trimmedTypeId || !trimmedPartName) {
    throw new Error("種類・種類ID・パーツ名を入力してください。");
  }

  const sameNameCategory = categories.find((category) => category.name === trimmedCategoryName);
  const sameIdCategory = categories.find((category) => category["type-id"] === trimmedTypeId);
  const hasCategoryNameConflict = !!sameNameCategory
    && sameNameCategory["type-id"] !== trimmedTypeId;
  if (hasCategoryNameConflict) {
    throw new Error(`種類「${trimmedCategoryName}」は種類ID ${sameNameCategory["type-id"]} で登録済みです。`);
  }
  const hasCategoryIdConflict = !!sameIdCategory
    && sameIdCategory.name !== trimmedCategoryName;
  if (hasCategoryIdConflict) {
    throw new Error(`種類ID「${trimmedTypeId}」は「${sameIdCategory.name}」で使用済みです。`);
  }

  const hasExactDuplicate = parts.some((part) => {
    const category = categories.find((candidate) => candidate["type-id"] === part["type-id"]);
    return category?.name === trimmedCategoryName
      && part["type-id"] === trimmedTypeId
      && part.name === trimmedPartName;
  });
  if (hasExactDuplicate) {
    throw new Error("同じ種類・種類ID・パーツ名のパーツがすでに登録されています。");
  }
}

/** プラロックチップだけは3ベイ内で同一パーツを重複採用できます。 */
export function canDuplicatePartAcrossBeys(part: PartEntry): boolean {
  const isLockChip = part["type-id"] === STATISTICS_PART_TYPE_IDS.lockChip;
  const isSpecialLockChip = SPECIAL_LOCK_CHIP_NAMES.some((name) => name === part.name.trim());
  return isLockChip && !isSpecialLockChip;
}

/** 1ベイ内の種類重複と、複数ベイ間の同一パーツ重複を検証します。 */
export function validateBeyDefinitions(
  beys: BeyDefinition[],
  parts: PartEntry[],
  requiredBeyCount: number,
): void {
  if (beys.length !== requiredBeyCount) {
    throw new Error(`${requiredBeyCount}個のベイを登録してください。`);
  }
  const partsById = new Map(parts.map((part) => [part["part-id"], part]));
  const usedPartIds = new Set<string>();

  for (const [index, bey] of beys.entries()) {
    if (!bey.parts.length) {
      throw new Error(`ベイ${index + 1}に1つ以上パーツを登録してください。`);
    }
    const usedTypeIds = new Set<string>();
    for (const partId of bey.parts) {
      const part = partsById.get(partId);
      if (!part) {
        throw new Error(`パーツID ${partId} がパーツマスターにありません。`);
      }
      if (usedPartIds.has(partId) && !canDuplicatePartAcrossBeys(part)) {
        throw new Error(`パーツ「${part.name}」は複数のベイに重複登録できません。`);
      }
      if (usedTypeIds.has(part["type-id"])) {
        throw new Error(`ベイ${index + 1}では同じ種類のパーツを複数登録できません。`);
      }
      usedPartIds.add(partId);
      usedTypeIds.add(part["type-id"]);
    }
  }
}

/** マスターの種類順にパーツIDを並べ直します。 */
export function sortPartIds(partsData: PartsData, partIds: string[]): string[] {
  const categoryOrder = new Map(
    partsData.categories.map((category) => [category["type-id"], category["sort-order"]]),
  );
  const partsById = new Map(partsData.parts.map((part) => [part["part-id"], part]));
  return [...partIds].sort((leftId, rightId) => {
    const left = partsById.get(leftId);
    const right = partsById.get(rightId);
    const leftOrder = left ? categoryOrder.get(left["type-id"]) ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
    const rightOrder = right ? categoryOrder.get(right["type-id"]) ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
    return leftOrder - rightOrder || leftId.localeCompare(rightId);
  });
}
