import type { StatisticsRegisteredEntry } from "@shared/types";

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
