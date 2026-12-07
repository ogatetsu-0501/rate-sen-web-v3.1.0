import type { BeyDefinition, PartsData } from "./masters";
import type { MatchRecord, TournamentRecord } from "./tournament";

export type StatisticsScopeType = "tournament" | "month" | "cumulative";

export type StatisticsCustomType = "blade-bit" | "blade-ratchet" | "blade-ratchet-bit";

export interface StatisticsTopNSettings {
  tournament: number;
  month: number;
  cumulative: number;
}

export interface StatisticsMetricEntry {
  key: string;
  name: string;
  "adoption-count": number;
  "adoption-denominator": number;
  "adoption-rate": number;
  "overall-adoption-count"?: number;
  "overall-adoption-denominator"?: number;
  "overall-adoption-rate"?: number;
  wins: number;
  losses: number;
  "match-count": number;
  "win-rate": number | null;
  "usage-count"?: number;
  "usage-denominator"?: number;
  "usage-share"?: number;
  "usage-label"?: string;
}

export interface StatisticsPartSection {
  key: "lock-chip" | "blade" | "assist-blade" | "over-blade" | "ratchet" | "bit";
  label: string;
  "sort-order": number;
  "denominator-label": string;
  rows: StatisticsMetricEntry[];
  "sub-rows"?: StatisticsMetricEntry[];
}

export interface StatisticsCustomEntry extends StatisticsMetricEntry {
  parts: string[];
  "adoption-delta": number;
  "win-rate-delta": number | null;
}

export interface StatisticsCustomGroup {
  type: StatisticsCustomType;
  label: string;
  "top-limit": number;
  "average-adoption-rate": number;
  "overall-win-rate": number | null;
  ranking: StatisticsCustomEntry[];
  scatter: StatisticsCustomEntry[];
}

export interface PublicStatisticsPeriod {
  "scope-type": StatisticsScopeType;
  "scope-key": string;
  label: string;
  "participant-entry-count": number;
  "registered-entry-count": number;
  "registered-bey-count": number;
  "coverage-rate": number;
  "match-count": number;
  parts: StatisticsPartSection[];
  customs: StatisticsCustomGroup[];
}

export interface PublicStatisticsData {
  version: number;
  "generated-at": string;
  settings: StatisticsTopNSettings;
  tournaments: PublicStatisticsPeriod[];
  months: PublicStatisticsPeriod[];
  cumulative: PublicStatisticsPeriod | null;
}

/** 非公開の大会別統計入力。公開統計には参加者キーや登録ベイを含めません。 */
export interface StatisticsRegisteredEntry {
  key: string;
  beys: BeyDefinition[];
  result: { wins: number; losses: number };
}

export interface TournamentStatisticsInput {
  version: 1;
  "tournament-id": string;
  "tournament-name": string;
  "held-on": string;
  "created-at": string;
  "finalized-at": string;
  revision: number;
  "participant-entry-count": number;
  "match-count": number;
  entries: StatisticsRegisteredEntry[];
}

/** 変更大会と影響する月だけを再集計します。累計は常に生成します。 */
export interface StatisticsDeltaPlan {
  "tournament-ids": string[];
  months: string[];
}

export interface BuildStatisticsFromInputsRequest {
  inputs: TournamentStatisticsInput[];
  parts: PartsData;
  settings?: Partial<StatisticsTopNSettings>;
  generatedAt?: string;
  selection?: StatisticsDeltaPlan;
}

/** 公開計算用。新規に必要な原本だけを渡して、確定済み統計入力と結合します。 */
export interface BuildBrowserStatisticsRequest extends Omit<BuildStatisticsFromInputsRequest, "inputs"> {
  cached: TournamentStatisticsInput[];
  bundles: { tournament: TournamentRecord; matches: MatchRecord[] }[];
}

export interface BrowserStatisticsResult {
  statistics: PublicStatisticsData;
  "statistics-input-updates": TournamentStatisticsInput[];
}
