import {
  SPECIAL_LOCK_CHIP_NAMES,
  STATISTICS_PART_TYPE_IDS,
} from "@shared/constants";
import type { BeyDefinition, PartEntry, PartsData } from "@shared/types";

export type BeyFeatureType =
  | "blade"
  | "blade-ratchet"
  | "blade-bit"
  | "ratchet-bit"
  | "blade-ratchet-bit"
  | "ratchet"
  | "bit";

export const BEY_FEATURE_LABELS: Record<BeyFeatureType, string> = {
  blade: "ブレード",
  "blade-ratchet": "ブレード × ラチェット",
  "blade-bit": "ブレード × ビット",
  "ratchet-bit": "ラチェット × ビット",
  "blade-ratchet-bit": "ブレード × ラチェット × ビット",
  ratchet: "ラチェット",
  bit: "ビット",
};

const BLADE_TYPE_IDS = new Set<string>([
  STATISTICS_PART_TYPE_IDS.mainBlade,
  STATISTICS_PART_TYPE_IDS.metalBlade,
  STATISTICS_PART_TYPE_IDS.blade,
  STATISTICS_PART_TYPE_IDS.ratchetBlade,
  STATISTICS_PART_TYPE_IDS.assistBlade,
  STATISTICS_PART_TYPE_IDS.overBlade,
]);

const BIT_TYPE_IDS = new Set<string>([
  STATISTICS_PART_TYPE_IDS.bit,
  STATISTICS_PART_TYPE_IDS.ratchetBit,
]);

interface Components {
  blade: { keys: string[]; names: string[] };
  ratchet: { keys: string[]; names: string[] };
  bit: { keys: string[]; names: string[] };
}

interface BeyFeatureDefinition {
  key: string;
  name: string;
}

function categoryOrder(partsData: PartsData): Map<string, number> {
  return new Map(partsData.categories.map((category) => [
    category["type-id"],
    category["sort-order"],
  ]));
}

function sortedResolvedParts(
  bey: BeyDefinition,
  partsById: Map<string, PartEntry>,
  order: Map<string, number>,
): PartEntry[] {
  return bey.parts
    .map((partId) => partsById.get(partId))
    .filter((part): part is PartEntry => !!part)
    .sort((left, right) => {
      const leftOrder = order.get(left["type-id"]) ?? Number.MAX_SAFE_INTEGER;
      const rightOrder = order.get(right["type-id"]) ?? Number.MAX_SAFE_INTEGER;
      return leftOrder - rightOrder
        || left.name.localeCompare(right.name, "ja")
        || left["part-id"].localeCompare(right["part-id"]);
    });
}

function lockToken(part: PartEntry): BeyFeatureDefinition {
  const special = SPECIAL_LOCK_CHIP_NAMES.find((name) => name === part.name.trim());
  return special
    ? { key: `lock:${special}`, name: special }
    : { key: "lock:plastic", name: "プラロックチップ" };
}

function componentsFor(
  bey: BeyDefinition,
  partsById: Map<string, PartEntry>,
  order: Map<string, number>,
): Components {
  const components: Components = {
    blade: { keys: [], names: [] },
    ratchet: { keys: [], names: [] },
    bit: { keys: [], names: [] },
  };

  for (const part of sortedResolvedParts(bey, partsById, order)) {
    if (part["type-id"] === STATISTICS_PART_TYPE_IDS.lockChip) {
      const token = lockToken(part);
      components.blade.keys.push(token.key);
      components.blade.names.push(token.name);
    } else {
      // ラチェット一体型ブレード／ビットは、どちらもラチェットの役割を持ちます。
      // 一体型のIDを各役割に共通して使用し、7分類の比較結果を一致させます。
      const typeId = part["type-id"];
      const hasBladeRole = BLADE_TYPE_IDS.has(typeId);
      const hasRatchetRole = typeId === STATISTICS_PART_TYPE_IDS.ratchet
        || typeId === STATISTICS_PART_TYPE_IDS.ratchetBlade
        || typeId === STATISTICS_PART_TYPE_IDS.ratchetBit;
      const hasBitRole = BIT_TYPE_IDS.has(typeId);
      if (hasBladeRole) {
        components.blade.keys.push(part["part-id"]);
        components.blade.names.push(part.name);
      }
      if (hasRatchetRole) {
        components.ratchet.keys.push(part["part-id"]);
        components.ratchet.names.push(part.name);
      }
      if (hasBitRole) {
        components.bit.keys.push(part["part-id"]);
        components.bit.names.push(part.name);
      }
    }
  }

  return components;
}

function definitionFor(type: BeyFeatureType, components: Components): BeyFeatureDefinition | null {
  const hasBlade = !!components.blade.keys.length;
  const hasRatchet = !!components.ratchet.keys.length;
  const hasBit = !!components.bit.keys.length;

  if (type === "blade") {
    return hasBlade
      ? { key: components.blade.keys.join("|"), name: components.blade.names.join(" / ") }
      : null;
  }
  if (type === "ratchet") {
    return hasRatchet
      ? { key: components.ratchet.keys.join("|"), name: components.ratchet.names.join(" / ") }
      : null;
  }
  if (type === "bit") {
    return hasBit
      ? { key: components.bit.keys.join("|"), name: components.bit.names.join(" / ") }
      : null;
  }
  if (type === "ratchet-bit") {
    return hasRatchet && hasBit ? {
      key: [...components.ratchet.keys, "bit", ...components.bit.keys].join("|"),
      name: [...components.ratchet.names, ...components.bit.names].join(" / "),
    } : null;
  }
  if (!hasBlade) {
    return null;
  }
  if (type === "blade-ratchet") {
    return hasRatchet ? {
      key: [...components.blade.keys, "ratchet", ...components.ratchet.keys].join("|"),
      name: [...components.blade.names, ...components.ratchet.names].join(" / "),
    } : null;
  }
  if (type === "blade-bit") {
    return hasBit ? {
      key: [...components.blade.keys, "bit", ...components.bit.keys].join("|"),
      name: [...components.blade.names, ...components.bit.names].join(" / "),
    } : null;
  }
  return hasRatchet && hasBit ? {
    key: [
      ...components.blade.keys,
      "ratchet",
      ...components.ratchet.keys,
      "bit",
      ...components.bit.keys,
    ].join("|"),
    name: [
      ...components.blade.names,
      ...components.ratchet.names,
      ...components.bit.names,
    ].join(" / "),
  } : null;
}

/** 同じパーツ表から複数の構成・分類を読み取るための索引。 */
export function createBeyFeatureReader(partsData: PartsData) {
  const partsById = new Map(partsData.parts.map((part) => [part["part-id"], part]));
  const order = categoryOrder(partsData);
  return (bey: BeyDefinition, type: BeyFeatureType) =>
    definitionFor(type, componentsFor(bey, partsById, order));
}

/** 同じパーツ表に対して、何度も索引を作らずにデッキを分類する。 */
export function createDeckFeatureReader(
  type: BeyFeatureType,
  partsData: PartsData,
): (beys: BeyDefinition[]) => Map<string, string> {
  const readFeature = createBeyFeatureReader(partsData);
  return (beys) => {
    const features = new Map<string, string>();
    for (const bey of beys) {
      const definition = readFeature(bey, type);
      if (definition) {
        features.set(definition.key, definition.name);
      }
    }
    return features;
  };
}

export function buildDeckFeatures(
  beys: BeyDefinition[],
  type: BeyFeatureType,
  partsData: PartsData,
): Map<string, string> {
  return createDeckFeatureReader(type, partsData)(beys);
}
