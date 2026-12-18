import { describe, expect, expectTypeOf, it } from "vitest";
import type {
  BeyDefinition, MatchRecord, PartsData, StatisticsCustomGroup, StatisticsPartSection,
  StatisticsScopeType, StatisticsTopNSettings, TournamentRecord,
} from "@shared/types";
import { buildPublicStatisticsData, buildStatisticsFromInputs, buildBrowserStatistics } from "@core/statistics";
import { collectTournamentStatisticsInput } from "@shared/statistics-input.mjs";
import { TOURNAMENT_BEY_COUNT } from "@shared/constants";

const partsData: PartsData = {
  version: 1,
  "updated-at": "2026-10-08T00:00:00Z",
  categories: [
    { "type-id": "Lo", name: "ロックチップ", "sort-order": 1, enabled: true },
    { "type-id": "OvBl", name: "オーバーブレード", "sort-order": 2, enabled: true },
    { "type-id": "MeBl", name: "メタルブレード", "sort-order": 3, enabled: true },
    { "type-id": "MaBl", name: "メインブレード", "sort-order": 4, enabled: true },
    { "type-id": "AsBl", name: "アシストブレード", "sort-order": 5, enabled: true },
    { "type-id": "Bl", name: "ブレード", "sort-order": 6, enabled: true },
    { "type-id": "RaBl", name: "ラチェット一体型ブレード", "sort-order": 7, enabled: true },
    { "type-id": "Ra", name: "ラチェット", "sort-order": 8, enabled: true },
    { "type-id": "RaBi", name: "ラチェット一体型ビット", "sort-order": 9, enabled: true },
    { "type-id": "Bi", name: "ビット", "sort-order": 10, enabled: true },
  ],
  parts: [
    { "part-id": "Lo-0001", "type-id": "Lo", "part-name-id": "0001", name: "ワルキューレ", enabled: true },
    { "part-id": "Lo-0002", "type-id": "Lo", "part-name-id": "0002", name: "エンペラー", enabled: true },
    { "part-id": "Lo-0003", "type-id": "Lo", "part-name-id": "0003", name: "ドラゴン", enabled: true },
    { "part-id": "Lo-0004", "type-id": "Lo", "part-name-id": "0004", name: "ナイト", enabled: true },
    { "part-id": "OvBl-0001", "type-id": "OvBl", "part-name-id": "0001", name: "O", enabled: true },
    { "part-id": "MeBl-0001", "type-id": "MeBl", "part-name-id": "0001", name: "メタルA", enabled: true },
    { "part-id": "MaBl-0001", "type-id": "MaBl", "part-name-id": "0001", name: "メインA", enabled: true },
    { "part-id": "AsBl-0001", "type-id": "AsBl", "part-name-id": "0001", name: "アシストA", enabled: true },
    { "part-id": "AsBl-0002", "type-id": "AsBl", "part-name-id": "0002", name: "アシストB", enabled: true },
    { "part-id": "Bl-0001", "type-id": "Bl", "part-name-id": "0001", name: "通常A", enabled: true },
    { "part-id": "RaBl-0001", "type-id": "RaBl", "part-name-id": "0001", name: "一体ブレードA", enabled: true },
    { "part-id": "Ra-0001", "type-id": "Ra", "part-name-id": "0001", name: "1-60", enabled: true },
    { "part-id": "Ra-0002", "type-id": "Ra", "part-name-id": "0002", name: "3-60", enabled: true },
    { "part-id": "Ra-0003", "type-id": "Ra", "part-name-id": "0003", name: "5-60", enabled: true },
    { "part-id": "Bi-0001", "type-id": "Bi", "part-name-id": "0001", name: "R", enabled: true },
    { "part-id": "Bi-0002", "type-id": "Bi", "part-name-id": "0002", name: "B", enabled: true },
    { "part-id": "RaBi-0001", "type-id": "RaBi", "part-name-id": "0001", name: "Tr", enabled: true },
  ],
};

function match(id: string, p1: string, p2: string, score1: number, score2: number): MatchRecord {
  return {
    "match-id": id,
    "player-1-management-id": p1,
    "player-2-management-id": p2,
    "player-1-score": score1,
    "player-2-score": score2,
    "round-name": "予選総当たり",
    "group-name": "A",
    "is-forfeit": false,
    "match-order": 1,
    status: "completed",
    "created-at": "2026-10-01T00:00:00Z",
    "updated-at": "2026-10-01T00:00:00Z",
  };
}

function tournament(): TournamentRecord {
  return {
    "tournament-id": "t-1",
    "tournament-name": "統計テスト",
    "held-on": "2026-10-01",
    "participant-ids": ["p1", "p2", "p3"],
    "preliminary-league-count": 1,
    "preliminary-match-count": 1,
    "finals-advance-mode": "standard",
    "preliminary-groups": { A: ["p1", "p2", "p3"] },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": "2026-10-01T01:00:00Z",
    "placement-player-ids": ["p1", "p2", "p3"],
    "bey-entries": {
      p1: [
        { parts: ["Lo-0003", "MaBl-0001", "AsBl-0001", "Ra-0001", "Bi-0001"] },
        { parts: ["Lo-0003", "Bl-0001", "Ra-0002", "Bi-0002"] },
        { parts: ["Lo-0001", "MeBl-0001", "AsBl-0002", "OvBl-0001", "Ra-0003", "RaBi-0001"] },
      ],
      p2: [
        { parts: ["Lo-0004", "MaBl-0001", "AsBl-0001", "Ra-0001", "Bi-0001"] },
        { parts: ["Lo-0002", "Bl-0001", "Ra-0002", "Bi-0002"] },
        { parts: ["Lo-0004", "RaBl-0001", "Ra-0003", "RaBi-0001"] },
      ],
    },
    "finalized-at": "2026-10-01T02:00:00Z",
    "created-at": "2026-10-01T00:00:00Z",
    "updated-at": "2026-10-01T02:00:00Z",
    revision: 1,
  };
}

describe("public statistics", () => {
  it("採用率・プラロック使用シェア・条件付きアシスト/オーバー採用率を集計する", () => {
    const data = buildPublicStatisticsData(
      [{ tournament: tournament(), matches: [match("m1", "p1", "p2", 4, 2)] }],
      partsData,
      { tournament: 2, month: 3, cumulative: 4 },
      "2026-10-08T00:00:00Z",
    );
    const period = data.tournaments[0];
    expect(period["participant-entry-count"]).toBe(3);
    expect(period["registered-entry-count"]).toBe(2);
    expect(period["coverage-rate"]).toBe(66.7);

    const lock = period.parts.find((section) => section.key === "lock-chip");
    const plastic = lock?.rows.find((row) => row.key === "lock:plastic");
    expect(lock?.["denominator-label"]).toBe("ロックチップ採用者を100%として算出");
    expect(plastic?.["adoption-rate"]).toBe(100);
    expect(plastic?.["overall-adoption-rate"]).toBe(100);
    expect(plastic?.["usage-share"]).toBe(66.7);
    const dragon = lock?.["sub-rows"]?.find((row) => row.name === "ドラゴン");
    expect(dragon?.["adoption-rate"]).toBe(50);
    expect(dragon?.["usage-share"]).toBe(50);
    expect(dragon?.["win-rate"]).toBe(100);

    const blade = period.parts.find((section) => section.key === "blade");
    expect(blade?.rows.find((row) => row.name === "メインA")?.["adoption-rate"]).toBe(100);
    expect(blade?.rows.find((row) => row.name === "メインA")?.["win-rate"]).toBe(50);

    const assist = period.parts.find((section) => section.key === "assist-blade");
    expect(assist?.rows.find((row) => row.name === "アシストA")?.["adoption-rate"]).toBe(66.7);
    expect(assist?.rows.find((row) => row.name === "アシストA")?.["overall-adoption-rate"]).toBe(100);
    expect(assist?.rows.find((row) => row.name === "アシストB")?.["adoption-rate"]).toBe(33.3);
    expect(assist?.rows.find((row) => row.name === "アシストB")?.["overall-adoption-rate"]).toBe(50);

    const over = period.parts.find((section) => section.key === "over-blade");
    expect(over?.rows.find((row) => row.name === "O")?.["adoption-rate"]).toBe(100);
    expect(JSON.stringify(data)).not.toContain('"p1"');
    expect(JSON.stringify(data)).not.toContain('"p2"');
  });

  it("ベイ収集OFFの大会はパーツ統計の母数・採用率に含まない", () => {
    const withoutBeyData = { ...tournament(), "collect-bey-data": false };
    const data = buildPublicStatisticsData(
      [{ tournament: withoutBeyData, matches: [match("m1", "p1", "p2", 4, 2)] }],
      partsData,
    );
    const period = data.tournaments[0];
    expect(period["participant-entry-count"]).toBe(0);
    expect(period["registered-entry-count"]).toBe(0);
    expect(period["registered-bey-count"]).toBe(0);
  });

  it("カスタム上位件数は範囲内の整数へ揃え、欠けた設定は10件にする", () => {
    const bundles = [{ tournament: tournament(), matches: [] }];
    expect(buildPublicStatisticsData(bundles, partsData, { tournament: 0, month: 101, cumulative: 3.75 }).settings)
      .toEqual({ tournament: 1, month: 100, cumulative: 3 });
    expect(buildPublicStatisticsData(bundles, partsData, { tournament: Infinity }).settings)
      .toEqual({ tournament: 10, month: 10, cumulative: 10 });
  });

  it("カスタム上位件数を期間別設定し、散布図用に平均との差を生成する", () => {
    const data = buildPublicStatisticsData(
      [{ tournament: tournament(), matches: [match("m1", "p1", "p2", 4, 2)] }],
      partsData,
      { tournament: 1, month: 2, cumulative: 3 },
      "2026-10-08T00:00:00Z",
    );
    const tournamentGroup = data.tournaments[0].customs.find((group) => group.type === "blade-bit");
    const monthGroup = data.months[0].customs.find((group) => group.type === "blade-bit");
    const cumulativeGroup = data.cumulative?.customs.find((group) => group.type === "blade-bit");

    expect(tournamentGroup?.["top-limit"]).toBe(1);
    expect(tournamentGroup?.ranking).toHaveLength(1);
    expect(monthGroup?.["top-limit"]).toBe(2);
    expect(monthGroup?.ranking).toHaveLength(1);
    expect(cumulativeGroup?.["top-limit"]).toBe(3);
    expect(cumulativeGroup?.ranking).toHaveLength(3);
    expect(tournamentGroup?.scatter.length).toBeGreaterThan(1);
    expect(tournamentGroup?.scatter.every((entry) => Number.isFinite(entry["adoption-delta"]))).toBe(true);
  });
});


describe("大会別統計入力", () => {
  it("複数月・同一選手・収集対象外を含め、圧縮済み入力と従来の原本入力が一致する", () => {
    const first = { tournament: tournament(), matches: [match("m1", "p1", "p2", 4, 2)] };
    const second = { tournament: { ...tournament(), "tournament-id": "t-2", "held-on": "2026-11-01" },
      matches: [match("m2", "p2", "p1", 4, 0), match("m3", "p1", "p2", 2, 2)] };
    const excluded = { tournament: { ...tournament(), "tournament-id": "t-3", "collect-bey-data": false },
      matches: [match("m4", "p1", "p2", 4, 0)] };
    const bundles = [first, second, excluded];
    const inputs = bundles.map(bundle => collectTournamentStatisticsInput(bundle, TOURNAMENT_BEY_COUNT));
    const settings = { tournament: 2, month: 3, cumulative: 4 };
    const generatedAt = "2026-11-02T00:00:00Z";
    expect(buildStatisticsFromInputs({ inputs, parts: partsData, settings, generatedAt }))
      .toEqual(buildPublicStatisticsData(bundles, partsData, settings, generatedAt));
    expect(inputs[0]["match-count"]).toBe(1);
    expect(inputs[1]["match-count"]).toBe(1);
    expect(inputs[1].entries.find(entry => entry.key === "t-2:p1")?.result).toEqual({ wins: 0, losses: 1 });
    expect(inputs[2]["participant-entry-count"]).toBe(0);
    expect(inputs[2].entries).toEqual([]);
    const data = buildStatisticsFromInputs({ inputs, parts: partsData });
    expect(data.cumulative?.["match-count"]).toBe(2);
    expect(data.cumulative?.["registered-entry-count"]).toBe(4);
    expect(data.cumulative?.["participant-entry-count"]).toBe(6);
  });
});


it("差分統計は変更大会と対象月だけを生成し、累計は全体計算と一致する", () => {
  const bundles = [
    { tournament: tournament(), matches: [match("a", "p1", "p2", 4, 2)] },
    { tournament: { ...tournament(), "tournament-id": "t-2", "held-on": "2026-11-01" }, matches: [match("b", "p2", "p1", 4, 0)] },
    { tournament: { ...tournament(), "tournament-id": "t-3", "held-on": "2026-11-02" }, matches: [] },
  ];
  const inputs = bundles.map(bundle => collectTournamentStatisticsInput(bundle, TOURNAMENT_BEY_COUNT));
  const full = buildStatisticsFromInputs({ inputs, parts: partsData });
  const delta = buildStatisticsFromInputs({ inputs, parts: partsData, selection: { "tournament-ids": ["t-2"], months: ["2026-11"] } });
  expect(full.months.map(period => period["scope-key"])).toEqual(["2026-11", "2026-10"]);
  expect(delta.tournaments).toEqual(full.tournaments.filter(period => period["scope-key"] === "t-2"));
  expect(delta.months).toEqual(full.months.filter(period => period["scope-key"] === "2026-11"));
  expect(delta.cumulative).toEqual(full.cumulative);
});


it("ブラウザ集計の公開部分は期間別集計に限定し、参加者別入力は更新分に分ける", () => {
  type Result = ReturnType<typeof buildBrowserStatistics>;
  type Period = {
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
  };
  expectTypeOf<Result["statistics"]>().toEqualTypeOf<{
    version: number;
    "generated-at": string;
    settings: StatisticsTopNSettings;
    tournaments: Period[];
    months: Period[];
    cumulative: Period | null;
  }>();
  expectTypeOf<Result["statistics-input-updates"][number]["entries"][number]>().toEqualTypeOf<{
    key: string;
    beys: BeyDefinition[];
    result: { wins: number; losses: number };
  }>();
});

it("ブラウザ生成では変更大会だけ抽出し、全原本の集計と一致する", () => {
  const first = { tournament: tournament(), matches: [match("a", "p1", "p2", 4, 2)] };
  const next = { tournament: { ...tournament(), "tournament-id": "t-2" }, matches: [match("b", "p2", "p1", 4, 0)] };
  const cached = [collectTournamentStatisticsInput(first, TOURNAMENT_BEY_COUNT)];
  const result = buildBrowserStatistics({ cached, bundles: [next], parts: partsData });
  expect(result["statistics-input-updates"]).toEqual([collectTournamentStatisticsInput(next, TOURNAMENT_BEY_COUNT)]);
  expect(result.statistics).toEqual(buildPublicStatisticsData([first, next], partsData));
  expect(() => buildBrowserStatistics({ cached, bundles: [first], parts: partsData })).toThrow("重複");
});

it("同日同時刻の表示順を保ち、未確定を除いて対象大会だけを出しても累計は変えない", () => {
  const make = (id: string, day: string, final = true) => ({
    tournament: {
      ...tournament(),
      "tournament-id": id,
      "held-on": day,
      "created-at": day + "T00:00:00Z",
      "finalized-at": final ? day + "T12:00:00Z" : "",
    },
    matches: [match("fixture-" + id, "p1", "p2", 4, 2)],
  });
  const bundles = [
    make("new", "2026-11-11"), make("same-first", "2026-11-10"),
    make("older", "2026-10-10"), make("same-second", "2026-11-10"),
    make("draft", "2026-12-04", false),
  ];
  const inputs = bundles.map(bundle => collectTournamentStatisticsInput(bundle, TOURNAMENT_BEY_COUNT));
  const original = structuredClone({ bundles, inputs });
  const full = buildPublicStatisticsData(bundles, partsData);
  expect(full.tournaments.map(period => period["scope-key"])).toEqual(["new", "same-second", "same-first", "older"]);
  expect(full.months.map(period => period["scope-key"])).toEqual(["2026-11", "2026-10"]);
  expect(full.cumulative?.["match-count"]).toBe(4);
  expect(buildStatisticsFromInputs({ inputs, parts: partsData })).toEqual(full);
  const delta = buildStatisticsFromInputs({
    inputs, parts: partsData,
    selection: { "tournament-ids": ["same-first", "draft", "same-second"], months: ["2026-11"] },
  });
  expect(delta.tournaments).toEqual(full.tournaments.slice(1, 3));
  expect(delta.months).toEqual(full.months.slice(0, 1));
  expect(delta.cumulative).toEqual(full.cumulative);
  expect({ bundles, inputs }).toEqual(original);
});
