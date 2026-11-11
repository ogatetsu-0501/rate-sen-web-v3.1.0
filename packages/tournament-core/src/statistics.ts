import {
  SPECIAL_LOCK_CHIP_NAMES,
  STATISTICS_PART_TYPE_IDS,
  TOURNAMENT_BEY_COUNT,
} from "@shared/constants";
import type {
  BeyDefinition,
  PartEntry,
  PartsData,
  PublicStatisticsData,
  PublicStatisticsPeriod,
  StatisticsCustomEntry,
  StatisticsCustomGroup,
  StatisticsCustomType,
  StatisticsMetricEntry,
  StatisticsPartSection,
  StatisticsScopeType,
  StatisticsTopNSettings,
} from "@shared/types";
import type { TournamentWithMatches } from "./rating";

interface PlayerMatchRecord {
  wins: number;
  losses: number;
}

interface RegisteredEntry {
  key: string;
  beys: BeyDefinition[];
  result: PlayerMatchRecord;
}

interface ScopeContext {
  bundles: TournamentWithMatches[];
  entries: RegisteredEntry[];
  participantEntryCount: number;
  matchCount: number;
}

interface MetricAccumulator {
  adopters: Set<string>;
  usageCount: number;
  wins: number;
  losses: number;
}

interface CustomAccumulator extends MetricAccumulator {
  parts: string[];
}

const DEFAULT_TOP_N_SETTINGS: StatisticsTopNSettings = {
  tournament: 10,
  month: 10,
  cumulative: 10,
};

const BASE_BLADE_TYPE_IDS = new Set<string>([
  STATISTICS_PART_TYPE_IDS.mainBlade,
  STATISTICS_PART_TYPE_IDS.metalBlade,
  STATISTICS_PART_TYPE_IDS.blade,
  STATISTICS_PART_TYPE_IDS.ratchetBlade,
]);

const CUSTOM_BLADE_TYPE_IDS = new Set<string>([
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

function roundRate(value: number): number {
  return Math.round(value * 10) / 10;
}

function percentage(numerator: number, denominator: number): number {
  return denominator ? roundRate((numerator / denominator) * 100) : 0;
}

function winRate(wins: number, losses: number): number | null {
  const matchCount = wins + losses;
  return matchCount ? percentage(wins, matchCount) : null;
}

function createAccumulator(): MetricAccumulator {
  return { adopters: new Set(), usageCount: 0, wins: 0, losses: 0 };
}

function addResult(accumulator: MetricAccumulator, result: PlayerMatchRecord): void {
  accumulator.wins += result.wins;
  accumulator.losses += result.losses;
}

function normalizeSettings(settings?: Partial<StatisticsTopNSettings>): StatisticsTopNSettings {
  function limit(value: number | undefined, fallback: number): number {
    if (!Number.isFinite(value)) {
      return fallback;
    }
    return Math.min(100, Math.max(1, Math.trunc(value ?? fallback)));
  }
  return {
    tournament: limit(settings?.tournament, DEFAULT_TOP_N_SETTINGS.tournament),
    month: limit(settings?.month, DEFAULT_TOP_N_SETTINGS.month),
    cumulative: limit(settings?.cumulative, DEFAULT_TOP_N_SETTINGS.cumulative),
  };
}

function categoryOrder(partsData: PartsData): Map<string, number> {
  return new Map(partsData.categories.map((category) => [
    category["type-id"],
    category["sort-order"],
  ]));
}

function categorySortOrder(partsData: PartsData, typeIds: string[]): number {
  const order = categoryOrder(partsData);
  return Math.min(...typeIds.map((typeId) => order.get(typeId) ?? Number.MAX_SAFE_INTEGER));
}

function sortParts(partsData: PartsData, parts: PartEntry[]): PartEntry[] {
  const order = categoryOrder(partsData);
  return [...parts].sort((left, right) => {
    const leftOrder = order.get(left["type-id"]) ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = order.get(right["type-id"]) ?? Number.MAX_SAFE_INTEGER;
    return leftOrder - rightOrder || left.name.localeCompare(right.name, "ja") || left["part-id"].localeCompare(right["part-id"]);
  });
}

function playerResults(bundle: TournamentWithMatches): Map<string, PlayerMatchRecord> {
  const results = new Map<string, PlayerMatchRecord>();
  function record(playerId: string): PlayerMatchRecord {
    const existing = results.get(playerId);
    if (existing) {
      return existing;
    }
    const created = { wins: 0, losses: 0 };
    results.set(playerId, created);
    return created;
  }

  for (const match of bundle.matches) {
    const player1Score = match["player-1-score"];
    const player2Score = match["player-2-score"];
    const isCompleted = match.status === "completed"
      && player1Score !== null
      && player2Score !== null
      && player1Score !== player2Score;
    if (!isCompleted) {
      continue;
    }
    const player1 = record(match["player-1-management-id"]);
    const player2 = record(match["player-2-management-id"]);
    if (player1Score > player2Score) {
      player1.wins += 1;
      player2.losses += 1;
    } else {
      player2.wins += 1;
      player1.losses += 1;
    }
  }
  return results;
}

function isCompleteBeyEntry(beys: BeyDefinition[] | undefined): beys is BeyDefinition[] {
  return !!beys
    && beys.length === TOURNAMENT_BEY_COUNT
    && beys.every((bey) => !!bey.parts.length);
}

function buildScopeContext(bundles: TournamentWithMatches[]): ScopeContext {
  const entries: RegisteredEntry[] = [];
  let participantEntryCount = 0;
  let matchCount = 0;

  for (const bundle of bundles) {
    const tournament = bundle.tournament;
    // ベイ情報の収集をOFFにした大会は、パーツ統計の母数にも含めません。
    if (tournament["collect-bey-data"] === false) {
      continue;
    }
    participantEntryCount += tournament["participant-ids"].length;
    matchCount += bundle.matches.filter((match) => {
      return match.status === "completed"
        && match["player-1-score"] !== null
        && match["player-2-score"] !== null
        && match["player-1-score"] !== match["player-2-score"];
    }).length;
    const results = playerResults(bundle);
    for (const playerId of tournament["participant-ids"]) {
      const beys = tournament["bey-entries"][playerId];
      if (!isCompleteBeyEntry(beys)) {
        continue;
      }
      entries.push({
        key: `${tournament["tournament-id"]}:${playerId}`,
        beys,
        result: results.get(playerId) ?? { wins: 0, losses: 0 },
      });
    }
  }

  return { bundles, entries, participantEntryCount, matchCount };
}

function metricEntry(
  key: string,
  name: string,
  accumulator: MetricAccumulator,
  adoptionDenominator: number,
  usageDenominator?: number,
  usageLabel?: string,
  overallAdoption?: { count: number; denominator: number },
): StatisticsMetricEntry {
  const matchCount = accumulator.wins + accumulator.losses;
  return {
    key,
    name,
    "adoption-count": accumulator.adopters.size,
    "adoption-denominator": adoptionDenominator,
    "adoption-rate": percentage(accumulator.adopters.size, adoptionDenominator),
    ...(overallAdoption ? {
      "overall-adoption-count": overallAdoption.count,
      "overall-adoption-denominator": overallAdoption.denominator,
      "overall-adoption-rate": percentage(overallAdoption.count, overallAdoption.denominator),
    } : {}),
    wins: accumulator.wins,
    losses: accumulator.losses,
    "match-count": matchCount,
    "win-rate": winRate(accumulator.wins, accumulator.losses),
    ...(usageDenominator !== undefined ? {
      "usage-count": accumulator.usageCount,
      "usage-denominator": usageDenominator,
      "usage-share": percentage(accumulator.usageCount, usageDenominator),
      ...(usageLabel ? { "usage-label": usageLabel } : {}),
    } : {}),
  };
}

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

  const plasticParts = sortParts(
    partsData,
    [...plasticPartIds]
      .map((partId) => partsById.get(partId))
      .filter((part): part is PartEntry => !!part),
  );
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

function buildPartSections(context: ScopeContext, partsData: PartsData): StatisticsPartSection[] {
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

function lockToken(part: PartEntry): { key: string; name: string } {
  const special = SPECIAL_LOCK_CHIP_NAMES.find((name) => name === part.name.trim());
  return special
    ? { key: `lock:${special}`, name: special }
    : { key: "lock:plastic", name: "プラロックチップ" };
}

function customComponents(
  bey: BeyDefinition,
  partsData: PartsData,
): { blade: { keys: string[]; names: string[] }; ratchet: { keys: string[]; names: string[] }; bit: { keys: string[]; names: string[] } } {
  const partsById = new Map(partsData.parts.map((part) => [part["part-id"], part]));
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

function buildCustomGroup(
  context: ScopeContext,
  partsData: PartsData,
  type: StatisticsCustomType,
  topLimit: number,
): StatisticsCustomGroup {
  const accumulators = new Map<string, CustomAccumulator>();
  for (const entry of context.entries) {
    for (const bey of entry.beys) {
      const definition = customDefinition(type, customComponents(bey, partsData));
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

  const baseEntries = [...accumulators.entries()].map(([key, accumulator]) => {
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
  const sorted = [...entries].sort((left, right) => {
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

function periodTopLimit(scopeType: StatisticsScopeType, settings: StatisticsTopNSettings): number {
  if (scopeType === "tournament") {
    return settings.tournament;
  }
  if (scopeType === "month") {
    return settings.month;
  }
  return settings.cumulative;
}

function buildPeriod(
  scopeType: StatisticsScopeType,
  scopeKey: string,
  label: string,
  bundles: TournamentWithMatches[],
  partsData: PartsData,
  settings: StatisticsTopNSettings,
): PublicStatisticsPeriod {
  const context = buildScopeContext(bundles);
  const topLimit = periodTopLimit(scopeType, settings);
  return {
    "scope-type": scopeType,
    "scope-key": scopeKey,
    label,
    "participant-entry-count": context.participantEntryCount,
    "registered-entry-count": context.entries.length,
    "registered-bey-count": context.entries.length * TOURNAMENT_BEY_COUNT,
    "coverage-rate": percentage(context.entries.length, context.participantEntryCount),
    "match-count": context.matchCount,
    parts: buildPartSections(context, partsData),
    customs: [
      buildCustomGroup(context, partsData, "blade-bit", topLimit),
      buildCustomGroup(context, partsData, "blade-ratchet", topLimit),
      buildCustomGroup(context, partsData, "blade-ratchet-bit", topLimit),
    ],
  };
}

function monthLabel(month: string): string {
  const [year, monthNumber] = month.split("-");
  const numericMonth = Number.parseInt(monthNumber ?? "", 10);
  return Number.isNaN(numericMonth) ? month : `${year}年${numericMonth}月`;
}

/**
 * 暗号化前の大会正データを管理者画面内だけで集計し、個人ID・生の対戦結果・ベイ登録を含まない公開統計を生成します。
 */
export function buildPublicStatisticsData(
  tournaments: TournamentWithMatches[],
  partsData: PartsData,
  settingsInput?: Partial<StatisticsTopNSettings>,
  generatedAt = "",
): PublicStatisticsData {
  const settings = normalizeSettings(settingsInput);
  const finalized = tournaments
    .filter((bundle) => !!bundle.tournament["finalized-at"])
    .sort((left, right) => {
      return left.tournament["held-on"].localeCompare(right.tournament["held-on"])
        || left.tournament["created-at"].localeCompare(right.tournament["created-at"]);
    });

  const tournamentPeriods = finalized
    .map((bundle) => buildPeriod(
      "tournament",
      bundle.tournament["tournament-id"],
      `${bundle.tournament["held-on"]}｜${bundle.tournament["tournament-name"]}`,
      [bundle],
      partsData,
      settings,
    ))
    .toReversed();

  const bundlesByMonth = new Map<string, TournamentWithMatches[]>();
  for (const bundle of finalized) {
    const month = bundle.tournament["held-on"].slice(0, 7);
    const current = bundlesByMonth.get(month) ?? [];
    current.push(bundle);
    bundlesByMonth.set(month, current);
  }
  const monthPeriods = [...bundlesByMonth.entries()]
    .sort(([left], [right]) => right.localeCompare(left))
    .map(([month, bundles]) => buildPeriod(
      "month",
      month,
      monthLabel(month),
      bundles,
      partsData,
      settings,
    ));

  return {
    version: 1,
    "generated-at": generatedAt,
    settings,
    tournaments: tournamentPeriods,
    months: monthPeriods,
    cumulative: finalized.length
      ? buildPeriod("cumulative", "all", "累計", finalized, partsData, settings)
      : null,
  };
}
