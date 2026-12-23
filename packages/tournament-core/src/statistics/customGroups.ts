import { SPECIAL_LOCK_CHIP_NAMES, STATISTICS_PART_TYPE_IDS } from "@shared/constants";
import type { BeyDefinition, PartEntry, PartsData, StatisticsCustomEntry, StatisticsCustomGroup, StatisticsCustomType } from "@shared/types";
import { addResult, createAccumulator, percentage, roundRate, winRate } from "./metrics";
import { BIT_TYPE_IDS, sortParts } from "./partCatalog";
import type { MetricAccumulator, ScopeContext } from "./types";

interface CustomAccumulator extends MetricAccumulator {
  parts: string[];
}

const CUSTOM_BLADE_TYPE_IDS = new Set<string>([
  STATISTICS_PART_TYPE_IDS.mainBlade,
  STATISTICS_PART_TYPE_IDS.metalBlade,
  STATISTICS_PART_TYPE_IDS.blade,
  STATISTICS_PART_TYPE_IDS.ratchetBlade,
  STATISTICS_PART_TYPE_IDS.assistBlade,
  STATISTICS_PART_TYPE_IDS.overBlade,
]);

function lockToken(part: PartEntry): { key: string; name: string } {
  const special = SPECIAL_LOCK_CHIP_NAMES.find((name) => name === part.name.trim());
  return special
    ? { key: `lock:${special}`, name: special }
    : { key: "lock:plastic", name: "プラロックチップ" };
}

function customComponents(
  bey: BeyDefinition,
  partsData: PartsData,
  partsById: ReadonlyMap<string, PartEntry>,
): { blade: { keys: string[]; names: string[] }; ratchet: { keys: string[]; names: string[] }; bit: { keys: string[]; names: string[] } } {
  const resolved = sortParts(
    partsData,
    bey.parts.map((partId) => partsById.get(partId)).filter((part): part is PartEntry => !!part),
  );
  const bladeKeys: string[] = [];
  const bladeNames: string[] = [];
  const ratchetKeys: string[] = [];
  const ratchetNames: string[] = [];
  const bitKeys: string[] = [];
  const bitNames: string[] = [];

  for (const part of resolved) {
    if (part["type-id"] === STATISTICS_PART_TYPE_IDS.lockChip) {
      const token = lockToken(part);
      bladeKeys.push(token.key);
      bladeNames.push(token.name);
      continue;
    }
    if (CUSTOM_BLADE_TYPE_IDS.has(part["type-id"])) {
      bladeKeys.push(part["part-id"]);
      bladeNames.push(part.name);
      continue;
    }
    if (part["type-id"] === STATISTICS_PART_TYPE_IDS.ratchet) {
      ratchetKeys.push(part["part-id"]);
      ratchetNames.push(part.name);
      continue;
    }
    if (BIT_TYPE_IDS.has(part["type-id"])) {
      bitKeys.push(part["part-id"]);
      bitNames.push(part.name);
    }
  }
  return {
    blade: { keys: bladeKeys, names: bladeNames },
    ratchet: { keys: ratchetKeys, names: ratchetNames },
    bit: { keys: bitKeys, names: bitNames },
  };
}

function customDefinition(
  type: StatisticsCustomType,
  components: ReturnType<typeof customComponents>,
): { key: string; parts: string[] } | null {
  const hasBlade = !!components.blade.keys.length;
  const hasRatchet = !!components.ratchet.keys.length;
  const hasBit = !!components.bit.keys.length;
  if (!hasBlade) {
    return null;
  }
  if (type === "blade-bit") {
    return hasBit ? {
      key: [...components.blade.keys, "bit", ...components.bit.keys].join("|"),
      parts: [...components.blade.names, ...components.bit.names],
    } : null;
  }
  if (type === "blade-ratchet") {
    return hasRatchet ? {
      key: [...components.blade.keys, "ratchet", ...components.ratchet.keys].join("|"),
      parts: [...components.blade.names, ...components.ratchet.names],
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
    parts: [...components.blade.names, ...components.ratchet.names, ...components.bit.names],
  } : null;
}

export function buildCustomGroup(
  context: ScopeContext,
  partsData: PartsData,
  type: StatisticsCustomType,
  topLimit: number,
): StatisticsCustomGroup {
  const accumulators = new Map<string, CustomAccumulator>();
  let partsById: ReadonlyMap<string, PartEntry> | undefined;
  for (const entry of context.entries) {
    for (const bey of entry.beys) {
      partsById ??= new Map(partsData.parts.map((part) => [part["part-id"], part]));
      const definition = customDefinition(type, customComponents(bey, partsData, partsById));
      if (!definition) {
        continue;
      }
      const accumulator = accumulators.get(definition.key) ?? {
        ...createAccumulator(),
        parts: definition.parts,
      };
      accumulator.adopters.add(entry.key);
      accumulator.usageCount += 1;
      addResult(accumulator, entry.result);
      accumulators.set(definition.key, accumulator);
    }
  }

  const baseEntries = Array.from(accumulators, ([key, accumulator]) => {
    return {
      key,
      name: accumulator.parts.join(" / "),
      parts: [...accumulator.parts],
      "adoption-count": accumulator.adopters.size,
      "adoption-denominator": context.entries.length,
      "adoption-rate": percentage(accumulator.adopters.size, context.entries.length),
      wins: accumulator.wins,
      losses: accumulator.losses,
      "match-count": accumulator.wins + accumulator.losses,
      "win-rate": winRate(accumulator.wins, accumulator.losses),
    };
  });
  const averageAdoptionRate = baseEntries.length
    ? roundRate(baseEntries.reduce((sum, entry) => sum + entry["adoption-rate"], 0) / baseEntries.length)
    : 0;
  const totalWins = baseEntries.reduce((sum, entry) => sum + entry.wins, 0);
  const totalLosses = baseEntries.reduce((sum, entry) => sum + entry.losses, 0);
  const overallWinRate = winRate(totalWins, totalLosses);
  const entries: StatisticsCustomEntry[] = baseEntries.map((entry) => ({
    ...entry,
    "adoption-delta": roundRate(entry["adoption-rate"] - averageAdoptionRate),
    "win-rate-delta": entry["win-rate"] === null || overallWinRate === null
      ? null
      : roundRate(entry["win-rate"] - overallWinRate),
  }));
  const sorted = entries.sort((left, right) => {
    return right["adoption-rate"] - left["adoption-rate"]
      || (right["win-rate"] ?? -1) - (left["win-rate"] ?? -1)
      || left.name.localeCompare(right.name, "ja");
  });

  function sameRankingScore(left: StatisticsCustomEntry, right: StatisticsCustomEntry): boolean {
    return left["adoption-rate"] === right["adoption-rate"]
      && left["win-rate"] === right["win-rate"];
  }

  function rankingWithoutCutoffTie(): StatisticsCustomEntry[] {
    if (sorted.length <= topLimit) {
      return sorted;
    }
    const boundary = sorted[topLimit - 1];
    if (!boundary) {
      return [];
    }
    const next = sorted[topLimit];
    if (!next || !sameRankingScore(boundary, next)) {
      return sorted.slice(0, topLimit);
    }
    let tieStart = topLimit - 1;
    while (tieStart > 0 && sameRankingScore(sorted[tieStart - 1], boundary)) {
      tieStart -= 1;
    }
    return sorted.slice(0, tieStart);
  }

  const labels: Record<StatisticsCustomType, string> = {
    "blade-bit": "ブレード × ビット",
    "blade-ratchet": "ブレード × ラチェット",
    "blade-ratchet-bit": "ブレード × ラチェット × ビット",
  };
  return {
    type,
    label: labels[type],
    "top-limit": topLimit,
    "average-adoption-rate": averageAdoptionRate,
    "overall-win-rate": overallWinRate,
    ranking: rankingWithoutCutoffTie(),
    scatter: sorted.filter((entry) => !!entry["match-count"]),
  };
}
