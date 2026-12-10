import { SPECIAL_LOCK_CHIP_NAMES, STATISTICS_PART_TYPE_IDS } from "@shared/constants";
import type { PartEntry, PartsData, StatisticsMetricEntry, StatisticsPartSection } from "@shared/types";
import { addResult, createAccumulator, metricEntry, type MetricAccumulator, type ScopeContext } from "./metrics";
import { BIT_TYPE_IDS, categorySortOrder, sortParts } from "./partCatalog";

const BASE_BLADE_TYPE_IDS = new Set<string>([
  STATISTICS_PART_TYPE_IDS.mainBlade,
  STATISTICS_PART_TYPE_IDS.metalBlade,
  STATISTICS_PART_TYPE_IDS.blade,
  STATISTICS_PART_TYPE_IDS.ratchetBlade,
]);

function exactPartMetrics(
  context: ScopeContext,
  partsData: PartsData,
): Map<string, MetricAccumulator> {
  const partsById = new Map(partsData.parts.map((part) => [part["part-id"], part]));
  const metrics = new Map<string, MetricAccumulator>();
  for (const entry of context.entries) {
    for (const bey of entry.beys) {
      for (const partId of bey.parts) {
        if (!partsById.has(partId)) {
          continue;
        }
        const accumulator = metrics.get(partId) ?? createAccumulator();
        accumulator.adopters.add(entry.key);
        accumulator.usageCount += 1;
        addResult(accumulator, entry.result);
        metrics.set(partId, accumulator);
      }
    }
  }
  return metrics;
}

function buildLockSection(
  context: ScopeContext,
  partsData: PartsData,
  exactMetrics: Map<string, MetricAccumulator>,
): StatisticsPartSection {
  const partsById = new Map(partsData.parts.map((part) => [part["part-id"], part]));
  const specialMetrics = new Map<string, MetricAccumulator>(
    SPECIAL_LOCK_CHIP_NAMES.map((name) => [name, createAccumulator()]),
  );
  const plastic = createAccumulator();
  const plasticPartIds = new Set<string>();
  const lockAdopters = new Set<string>();
  let lockUsageCount = 0;

  for (const entry of context.entries) {
    for (const bey of entry.beys) {
      const lockParts = bey.parts
        .map((partId) => partsById.get(partId))
        .filter((part): part is PartEntry => part?.["type-id"] === STATISTICS_PART_TYPE_IDS.lockChip);
      if (lockParts.length) {
        lockAdopters.add(entry.key);
      }
      for (const part of lockParts) {
        lockUsageCount += 1;
        const special = SPECIAL_LOCK_CHIP_NAMES.find((name) => name === part.name.trim());
        if (special) {
          const accumulator = specialMetrics.get(special) ?? createAccumulator();
          accumulator.adopters.add(entry.key);
          accumulator.usageCount += 1;
          addResult(accumulator, entry.result);
          specialMetrics.set(special, accumulator);
          continue;
        }
        plastic.adopters.add(entry.key);
        plastic.usageCount += 1;
        addResult(plastic, entry.result);
        plasticPartIds.add(part["part-id"]);
      }
    }
  }

  const rows: StatisticsMetricEntry[] = [];
  for (const name of SPECIAL_LOCK_CHIP_NAMES) {
    const accumulator = specialMetrics.get(name) ?? createAccumulator();
    if (accumulator.usageCount) {
      rows.push(metricEntry(
        `lock:${name}`,
        name,
        accumulator,
        lockAdopters.size,
        undefined,
        undefined,
        { count: accumulator.adopters.size, denominator: context.entries.length },
      ));
    }
  }
  if (plastic.usageCount) {
    rows.push(metricEntry(
      "lock:plastic",
      "プラロックチップ",
      plastic,
      lockAdopters.size,
      lockUsageCount,
      "ロックチップ全体",
      { count: plastic.adopters.size, denominator: context.entries.length },
    ));
  }

  const catalogPlasticParts: PartEntry[] = [];
  for (const partId of plasticPartIds) {
    const part = partsById.get(partId);
    if (part) catalogPlasticParts.push(part);
  }
  const plasticParts = sortParts(partsData, catalogPlasticParts);
  const subRows = plasticParts
    .map((part) => metricEntry(
      part["part-id"],
      part.name,
      exactMetrics.get(part["part-id"]) ?? createAccumulator(),
      lockAdopters.size,
      plastic.usageCount,
      "プラロックチップ内",
      {
        count: (exactMetrics.get(part["part-id"]) ?? createAccumulator()).adopters.size,
        denominator: context.entries.length,
      },
    ))
    .sort((left, right) => right["adoption-rate"] - left["adoption-rate"]
      || (right["win-rate"] ?? -1) - (left["win-rate"] ?? -1)
      || right["usage-share"]! - left["usage-share"]!
      || left.name.localeCompare(right.name, "ja"));

  return {
    key: "lock-chip",
    label: "ロックチップ",
    "sort-order": categorySortOrder(partsData, [STATISTICS_PART_TYPE_IDS.lockChip]),
    "denominator-label": "ロックチップ採用者を100%として算出",
    rows,
    ...(subRows.length ? { "sub-rows": subRows } : {}),
  };
}

function partRowsForTypes(
  context: ScopeContext,
  partsData: PartsData,
  exactMetrics: Map<string, MetricAccumulator>,
  typeIds: Set<string>,
): StatisticsMetricEntry[] {
  return partsData.parts
    .filter((part) => typeIds.has(part["type-id"]) && !!exactMetrics.get(part["part-id"])?.usageCount)
    .map((part) => metricEntry(
      part["part-id"],
      part.name,
      exactMetrics.get(part["part-id"]) ?? createAccumulator(),
      context.entries.length,
      undefined,
      undefined,
      {
        count: (exactMetrics.get(part["part-id"]) ?? createAccumulator()).adopters.size,
        denominator: context.entries.length,
      },
    ))
    .sort((left, right) => right["adoption-rate"] - left["adoption-rate"]
      || (right["win-rate"] ?? -1) - (left["win-rate"] ?? -1)
      || left.name.localeCompare(right.name, "ja"));
}

function conditionalBladeSection(
  context: ScopeContext,
  partsData: PartsData,
  exactMetrics: Map<string, MetricAccumulator>,
  key: "assist-blade" | "over-blade",
): StatisticsPartSection {
  const partsById = new Map(partsData.parts.map((part) => [part["part-id"], part]));
  const isAssist = key === "assist-blade";
  const targetTypeId = isAssist
    ? STATISTICS_PART_TYPE_IDS.assistBlade
    : STATISTICS_PART_TYPE_IDS.overBlade;
  const accumulators = new Map<string, MetricAccumulator>();
  let denominator = 0;

  for (const entry of context.entries) {
    for (const bey of entry.beys) {
      const resolvedParts = bey.parts
        .map((partId) => partsById.get(partId))
        .filter((part): part is PartEntry => !!part);
      const hasMain = resolvedParts.some((part) => part["type-id"] === STATISTICS_PART_TYPE_IDS.mainBlade);
      const hasMetal = resolvedParts.some((part) => part["type-id"] === STATISTICS_PART_TYPE_IDS.metalBlade);
      const isEligible = isAssist ? hasMain || hasMetal : hasMetal;
      if (!isEligible) {
        continue;
      }
      denominator += 1;
      for (const part of resolvedParts.filter((candidate) => candidate["type-id"] === targetTypeId)) {
        const accumulator = accumulators.get(part["part-id"]) ?? createAccumulator();
        // 条件付き採用率は「対象ベイ数」が母数なので、ベイごとに一意なキーを使います。
        accumulator.adopters.add(`${entry.key}:${denominator}`);
        accumulator.usageCount += 1;
        addResult(accumulator, entry.result);
        accumulators.set(part["part-id"], accumulator);
      }
    }
  }

  const rows = sortParts(
    partsData,
    partsData.parts.filter((part) => part["type-id"] === targetTypeId && !!accumulators.get(part["part-id"])?.usageCount),
  )
    .map((part) => metricEntry(
      part["part-id"],
      part.name,
      accumulators.get(part["part-id"]) ?? createAccumulator(),
      denominator,
      undefined,
      undefined,
      {
        count: (exactMetrics.get(part["part-id"]) ?? createAccumulator()).adopters.size,
        denominator: context.entries.length,
      },
    ))
    .sort((left, right) => right["adoption-rate"] - left["adoption-rate"]
      || (right["win-rate"] ?? -1) - (left["win-rate"] ?? -1)
      || left.name.localeCompare(right.name, "ja"));

  return {
    key,
    label: isAssist ? "アシストブレード" : "オーバーブレード",
    "sort-order": categorySortOrder(partsData, [targetTypeId]),
    "denominator-label": isAssist
      ? "メインブレードまたはメタルブレード採用ベイを100%として算出"
      : "メタルブレード採用ベイを100%として算出",
    rows,
  };
}

export function buildPartSections(context: ScopeContext, partsData: PartsData): StatisticsPartSection[] {
  const exactMetrics = exactPartMetrics(context, partsData);
  const sections: StatisticsPartSection[] = [
    buildLockSection(context, partsData, exactMetrics),
    {
      key: "blade",
      label: "ブレード",
      "sort-order": categorySortOrder(partsData, [...BASE_BLADE_TYPE_IDS]),
      "denominator-label": "",
      rows: partRowsForTypes(context, partsData, exactMetrics, BASE_BLADE_TYPE_IDS),
    },
    conditionalBladeSection(context, partsData, exactMetrics, "assist-blade"),
    conditionalBladeSection(context, partsData, exactMetrics, "over-blade"),
    {
      key: "ratchet",
      label: "ラチェット",
      "sort-order": categorySortOrder(partsData, [STATISTICS_PART_TYPE_IDS.ratchet]),
      "denominator-label": "",
      rows: partRowsForTypes(
        context,
        partsData,
        exactMetrics,
        new Set([STATISTICS_PART_TYPE_IDS.ratchet]),
      ),
    },
    {
      key: "bit",
      label: "ビット",
      "sort-order": categorySortOrder(partsData, [...BIT_TYPE_IDS]),
      "denominator-label": "",
      rows: partRowsForTypes(context, partsData, exactMetrics, BIT_TYPE_IDS),
    },
  ];
  return sections
    .filter((section) => !!section.rows.length || !!section["sub-rows"]?.length)
    .sort((left, right) => left["sort-order"] - right["sort-order"] || left.label.localeCompare(right.label, "ja"));
}
