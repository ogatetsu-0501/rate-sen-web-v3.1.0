import { MIN_STATISTICS_TOP_LIMIT, MAX_STATISTICS_TOP_LIMIT } from "../../packages/shared/src/statistics-input.mjs";
import { PublicationRequestError } from "../publication/publication-errors.mjs";

const STATISTICS_PATH = "/data/statistics.json";
const SCOPES = ["tournament", "month", "cumulative"];

/** 公開統計の期間順を従来のブラウザ集計と揃えます。 */
function orderedPeriods(tournaments) {
  const sorted = tournaments.slice().sort((left, right) =>
    left["held-on"].localeCompare(right["held-on"]) || left["created-at"].localeCompare(right["created-at"]));
  return {
    "tournament-ids": sorted.map(tournament => tournament["tournament-id"]).reverse(),
    months: [...new Set(sorted.map(tournament => tournament["held-on"].slice(0, 7)))].sort().reverse(),
  };
}

function validPeriod(period, scope, key) {
  return period?.["scope-type"] === scope && period["scope-key"] === key
    && typeof period.label === "string" && Array.isArray(period.parts) && Array.isArray(period.customs)
    && ["participant-entry-count", "registered-entry-count", "registered-bey-count", "match-count", "coverage-rate"]
      .every(field => Number.isFinite(period[field]) && period[field] >= 0);
}

function validSettings(settings) {
  return SCOPES.every(scope => Number.isSafeInteger(settings?.[scope]) && settings[scope] >= MIN_STATISTICS_TOP_LIMIT && settings[scope] <= MAX_STATISTICS_TOP_LIMIT);
}

function periodMap(periods, scope, keys) {
  if (!Array.isArray(periods) || periods.length !== keys.length) return undefined;
  const byKey = new Map(periods.map(period => [period?.["scope-key"], period]));
  if (byKey.size !== keys.length || !keys.every(key => validPeriod(byKey.get(key), scope, key))) return undefined;
  return byKey;
}

/** 既存期間がすべて揃う場合だけ差分計算を許可。旧形式・不足時は全体生成へ戻します。 */
export function planStatisticsUpdate(candidate, originals, nextTournaments, targetId) {
  const previous = JSON.parse(candidate.files[STATISTICS_PATH]);
  const previousOrder = orderedPeriods(originals);
  const nextOrder = orderedPeriods(nextTournaments);
  const target = nextTournaments.find(tournament => tournament["tournament-id"] === targetId);
  const old = originals.find(tournament => tournament["tournament-id"] === targetId);
  const affectedMonths = new Set([old?.["held-on"].slice(0, 7), target["held-on"].slice(0, 7)]);
  const selection = { "tournament-ids": [targetId], months: nextOrder.months.filter(month => affectedMonths.has(month)) };
  const oldTournaments = periodMap(previous.tournaments, "tournament", previousOrder["tournament-ids"]);
  const oldMonths = periodMap(previous.months, "month", previousOrder.months);
  const canReuse = candidate["statistics-reuse-version"] === 1 && previous.version === 1
    && validSettings(previous.settings) && !!oldTournaments && !!oldMonths
    && validPeriod(previous.cumulative, "cumulative", "all");
  return { previous, nextOrder, selection, canReuse };
}

/** 数値の再計算はせず、ブラウザの更新期間だけを確定済み期間へ合流します。 */
export function resolveStatisticsUpdate(input, plan) {
  const mode = input["statistics-mode"];
  const statistics = input.statistics;
  // 旧ブラウザが方式を送らない場合は、統計をそのまま通し、この結果を差分再利用の対象にしません。
  if (mode === undefined) return { statistics, reusable: false };
  const isDelta = mode === "delta-v1";
  const isKnownMode = isDelta || mode === "full-v1";
  const hasUsablePlan = !!plan && isKnownMode && (!isDelta || plan.canReuse);
  const hasValidStatistics = hasUsablePlan && statistics?.version === 1
    && validSettings(statistics.settings)
    && validPeriod(statistics.cumulative, "cumulative", "all")
    && typeof statistics["generated-at"] === "string";
  if (!hasValidStatistics) {
    throw new PublicationRequestError("統計の更新形式が不正です。");
  }
  const selected = isDelta ? plan.selection : plan.nextOrder;
  const tournaments = periodMap(statistics.tournaments, "tournament", selected["tournament-ids"]);
  const months = periodMap(statistics.months, "month", selected.months);
  if (!tournaments || !months) throw new PublicationRequestError("統計の更新対象が一致しません。");
  // 設定変更を混在させません。全体生成でも既存の有効な設定を使用します。
  const previousSettings = plan.previous.settings;
  const matchesSettings = !validSettings(previousSettings)
    || SCOPES.every(scope => previousSettings[scope] === statistics.settings[scope]);
  if (!matchesSettings) throw new PublicationRequestError("統計の集計設定が一致しません。");
  // 全体生成では壊れた旧期間を参照しません。
  const previousTournaments = new Map(isDelta ? plan.previous.tournaments.map(period => [period["scope-key"], period]) : []);
  const previousMonths = new Map(isDelta ? plan.previous.months.map(period => [period["scope-key"], period]) : []);
  return {
    reusable: true,
    statistics: {
      version: 1, "generated-at": statistics["generated-at"], settings: statistics.settings,
      tournaments: plan.nextOrder["tournament-ids"].map(key => tournaments.get(key) ?? previousTournaments.get(key)),
      months: plan.nextOrder.months.map(key => months.get(key) ?? previousMonths.get(key)),
      cumulative: statistics.cumulative,
    },
  };
}
