import type { StatisticsMetricEntry, StatisticsRegisteredEntry, TournamentStatisticsInput } from "@shared/types";

export interface ScopeContext {
  entries: StatisticsRegisteredEntry[];
  participantEntryCount: number;
  matchCount: number;
}

export interface MetricAccumulator {
  adopters: Set<string>;
  usageCount: number;
  wins: number;
  losses: number;
}

export function roundRate(value: number): number {
  return Math.round(value * 10) / 10;
}

/** 採用率・使用率は分母が0でも0%として表示する。 */
export function percentage(numerator: number, denominator: number): number {
  return denominator ? roundRate((numerator / denominator) * 100) : 0;
}

/** 試合なしは勝率未集計（null）。試合があって全敗した場合の0%とは区別する。 */
export function winRate(wins: number, losses: number): number | null {
  const matchCount = wins + losses;
  return matchCount ? percentage(wins, matchCount) : null;
}

export function createAccumulator(): MetricAccumulator {
  return { adopters: new Set(), usageCount: 0, wins: 0, losses: 0 };
}

export function addResult(accumulator: MetricAccumulator, result: StatisticsRegisteredEntry["result"]): void {
  accumulator.wins += result.wins;
  accumulator.losses += result.losses;
}

export function buildScopeContext(inputs: TournamentStatisticsInput[]): ScopeContext {
  const entries: StatisticsRegisteredEntry[] = [];
  let participantEntryCount = 0;
  let matchCount = 0;
  for (const input of inputs) {
    participantEntryCount += input["participant-entry-count"];
    matchCount += input["match-count"];
    for (const entry of input.entries) entries.push(entry);
  }
  return { entries, participantEntryCount, matchCount };
}

function metricUsageFields(usageCount: number, denominator: number | undefined, label: string | undefined) {
  if (denominator === undefined) return {};
  return {
    "usage-count": usageCount,
    "usage-denominator": denominator,
    "usage-share": percentage(usageCount, denominator),
    ...(label ? { "usage-label": label } : {}),
  };
}

export function metricEntry(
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
    ...metricUsageFields(accumulator.usageCount, usageDenominator, usageLabel),
  };
}
