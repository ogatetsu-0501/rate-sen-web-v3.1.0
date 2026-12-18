import { TOURNAMENT_BEY_COUNT } from "@shared/constants";
import type {
  PartsData, PublicStatisticsData, PublicStatisticsPeriod, StatisticsScopeType, StatisticsTopNSettings,
  TournamentStatisticsInput, BuildStatisticsFromInputsRequest, BuildBrowserStatisticsRequest, BrowserStatisticsResult,
} from "@shared/types";
import { collectTournamentStatisticsInput, MIN_STATISTICS_TOP_LIMIT, MAX_STATISTICS_TOP_LIMIT } from "@shared/statistics-input.mjs";
import type { TournamentWithMatches } from "./rating";
import { buildCustomGroup } from "./statistics/customGroups";
import { buildScopeContext, percentage } from "./statistics/metrics";
import { buildPartSections } from "./statistics/partSections";

const DEFAULT_TOP_N_SETTINGS: StatisticsTopNSettings = {
  tournament: 10,
  month: 10,
  cumulative: 10,
};

function normalizeSettings(settings?: Partial<StatisticsTopNSettings>): StatisticsTopNSettings {
  function limit(value: number | undefined, fallback: number): number {
    if (!Number.isFinite(value)) {
      return fallback;
    }
    return Math.min(MAX_STATISTICS_TOP_LIMIT, Math.max(MIN_STATISTICS_TOP_LIMIT, Math.trunc(value ?? fallback)));
  }
  return {
    tournament: limit(settings?.tournament, DEFAULT_TOP_N_SETTINGS.tournament),
    month: limit(settings?.month, DEFAULT_TOP_N_SETTINGS.month),
    cumulative: limit(settings?.cumulative, DEFAULT_TOP_N_SETTINGS.cumulative),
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
  inputs: TournamentStatisticsInput[],
  partsData: PartsData,
  settings: StatisticsTopNSettings,
): PublicStatisticsPeriod {
  const context = buildScopeContext(inputs);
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
  // 生試合・登録ベイの抽出は大会ごとに一度だけ行います。
  const inputs: TournamentStatisticsInput[] = [];
  for (const bundle of tournaments) {
    if (bundle.tournament["finalized-at"]) {
      inputs.push(collectTournamentStatisticsInput(bundle, TOURNAMENT_BEY_COUNT));
    }
  }
  return buildStatisticsFromInputs({ inputs, parts: partsData, settings: settingsInput, generatedAt });
}

/** 同じ集計ロジックで、保存済みの大会別入力から公開統計を組み立てます。 */
export function buildStatisticsFromInputs(request: BuildStatisticsFromInputsRequest): PublicStatisticsData {
  const { inputs, parts: partsData, generatedAt = "" } = request;
  const settings = normalizeSettings(request.settings);
  const finalized = inputs.filter(input => !!input["finalized-at"])
    .sort((left, right) => left["held-on"].localeCompare(right["held-on"])
      || left["created-at"].localeCompare(right["created-at"]));

  // 差分計算でも累計の母数は全大会とし、公開済みの丸め値を加減算しません。
  const selectedTournamentIds = request.selection ? new Set(request.selection["tournament-ids"]) : undefined;
  const selectedMonths = request.selection ? new Set(request.selection.months) : undefined;
  const tournamentPeriods: PublicStatisticsPeriod[] = [];
  for (const input of finalized) {
    if (selectedTournamentIds && !selectedTournamentIds.has(input["tournament-id"])) continue;
    tournamentPeriods.push(buildPeriod(
      "tournament", input["tournament-id"], input["held-on"] + "｜" + input["tournament-name"],
      [input], partsData, settings,
    ));
  }
  // 集計は従来どおり古い順。自分で作った表示一覧だけ最新順に反転します。
  tournamentPeriods.reverse();

  const inputsByMonth = new Map<string, TournamentStatisticsInput[]>();
  for (const input of finalized) {
    const month = input["held-on"].slice(0, 7);
    const current = inputsByMonth.get(month) ?? [];
    current.push(input);
    inputsByMonth.set(month, current);
  }
  const monthEntries: [string, TournamentStatisticsInput[]][] = [];
  for (const [month, monthInputs] of inputsByMonth) {
    if (!selectedMonths || selectedMonths.has(month)) monthEntries.push([month, monthInputs]);
  }
  const monthPeriods = monthEntries
    .sort(([left], [right]) => right.localeCompare(left))
    .map(([month, monthInputs]) => buildPeriod("month", month, monthLabel(month), monthInputs, partsData, settings));

  return {
    version: 1,
    "generated-at": generatedAt,
    settings,
    tournaments: tournamentPeriods,
    months: monthPeriods,
    cumulative: finalized.length ? buildPeriod("cumulative", "all", "累計", finalized, partsData, settings) : null,
  };
}


/** 管理者ブラウザで、必要な大会の統計入力と公開統計を一度に生成します。 */
export function buildBrowserStatistics(request: BuildBrowserStatisticsRequest): BrowserStatisticsResult {
  const updates = request.bundles.map(bundle => collectTournamentStatisticsInput(bundle, TOURNAMENT_BEY_COUNT));
  const inputs = request.cached.concat(updates);
  // 確定済み入力の重複・誤置換を防ぎます。
  const ids = new Set(inputs.map(input => input["tournament-id"]));
  if (ids.size !== inputs.length) throw new Error("大会別統計入力が重複しています。");
  const statistics = buildStatisticsFromInputs({
    inputs, parts: request.parts, settings: request.settings,
    generatedAt: request.generatedAt, selection: request.selection,
  });
  return { statistics, "statistics-input-updates": updates };
}
