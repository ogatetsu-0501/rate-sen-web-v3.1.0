import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveStatisticsUpdate } from "../statistics/statistics-delta.mjs";

const settings = { tournament: 10, month: 10, cumulative: 10 };
const valueOfPeriod = (scope, key) => ({
  "scope-type": scope,
  "scope-key": key,
  label: key,
  parts: [],
  customs: [],
  "participant-entry-count": 0,
  "registered-entry-count": 0,
  "registered-bey-count": 0,
  "match-count": 0,
  "coverage-rate": 0,
});
const order = { "tournament-ids": ["new", "old"], months: ["2026-12", "2026-11"] };
const statistics = {
  version: 1, "generated-at": "2026-12-14T00:00:00Z", settings,
  cumulative: valueOfPeriod("cumulative", "all"),
  tournaments: order["tournament-ids"].map(key => valueOfPeriod("tournament", key)),
  months: order.months.map(key => valueOfPeriod("month", key)),
};
const plan = {
  previous: statistics,
  nextOrder: order,
  selection: { "tournament-ids": ["new"], months: ["2026-12"] },
  canReuse: true,
};

test("モード未指定の旧クライアントは従来の統計をそのまま通し、再利用扱いにしない", () => {
  assert.deepEqual(resolveStatisticsUpdate({ statistics }, undefined), { statistics, reusable: false });
});

test("全体統計の更新には再利用可能な旧期間を要求せず、対象の表示順を保つ", () => {
  const full = { ...statistics, tournaments: [...statistics.tournaments].reverse() };
  assert.deepEqual(resolveStatisticsUpdate({ "statistics-mode": "full-v1", statistics: full }, { ...plan, canReuse: false }),
    { reusable: true, statistics });
});

test("差分統計の更新では同じ対象だけを差し替え、旧期間と表示順を維持する", () => {
  const latest = { ...statistics.tournaments[0], label: "更新後" };
  const month = statistics.months[0];
  const result = resolveStatisticsUpdate({
    "statistics-mode": "delta-v1",
    statistics: { ...statistics, tournaments: [latest], months: [month] },
  }, plan);
  assert.equal(result.reusable, true);
  assert.deepEqual(result.statistics.tournaments, [latest, statistics.tournaments[1]]);
  assert.deepEqual(result.statistics.months, statistics.months);
});

for (const [label, mode, inputStatistics, updatePlan] of [
  ["計画なし", "full-v1", statistics, undefined],
  ["未知の方式", "future", statistics, plan],
  ["差分元が再利用不可", "delta-v1", statistics, { ...plan, canReuse: false }],
  ["統計の版が不一致", "full-v1", { ...statistics, version: 2 }, plan],
  ["表示件数が上限超過", "full-v1", { ...statistics, settings: { ...settings, month: 101 } }, plan],
  ["表示件数が小数", "full-v1", { ...statistics, settings: { ...settings, month: 1.5 } }, plan],
  ["表示件数が範囲外", "full-v1", { ...statistics, settings: { ...settings, month: 0 } }, plan],
  ["累計の集計種別が不一致", "full-v1", { ...statistics, cumulative: valueOfPeriod("month", "all") }, plan],
  ["生成時刻が未設定", "full-v1", { ...statistics, "generated-at": null }, plan],
]) {
  test(`方式・生成物の条件違反は従来のエラーになる: ${label}`, () => {
    assert.throws(() => resolveStatisticsUpdate({ "statistics-mode": mode, statistics: inputStatistics }, updatePlan),
      { message: "統計の更新形式が不正です。", status: 400 });
  });
}

for (const [label, inputStatistics, message] of [
  ["対象大会不足", { ...statistics, tournaments: statistics.tournaments.slice(0, 1) }, "統計の更新対象が一致しません。"],
  ["集計設定違い", { ...statistics, settings: { ...settings, month: 5 } }, "統計の集計設定が一致しません。"],
]) {
  test(`形式検証後のエラーを区別する: ${label}`, () => {
    assert.throws(() => resolveStatisticsUpdate({ "statistics-mode": "full-v1", statistics: inputStatistics }, plan),
      { message, status: 400 });
  });
}

test("統計の表示件数は1件・100件を上下限として受け付ける", () => {
  const adjusted = { ...statistics, settings: { tournament: 1, month: 100, cumulative: 100 } };
  assert.deepEqual(resolveStatisticsUpdate({ "statistics-mode": "full-v1", statistics: adjusted },
    { ...plan, previous: adjusted }), { statistics: adjusted, reusable: true });
});
