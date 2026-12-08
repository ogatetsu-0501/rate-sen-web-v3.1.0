import test from "node:test";
import assert from "node:assert/strict";
import { buildPreviewStatistics, validateSnapshot, validateTournamentSnapshot } from "../tournaments/validate.mjs";

/** 本番の選手情報を使わず、保存形式と集計JSONの互換性を確認します。 */
function fixture() {
  return {
    version: 1,
    tournament: {
      "tournament-id": "sample-2026-11",
      "tournament-name": "合成テスト大会",
      "held-on": "2026-11-20",
      "participant-ids": ["0001", "0002"],
      "finalized-at": "2026-11-20T00:00:00Z",
      revision: 1,
    },
    matches: [
      {
        "match-id": "m-1",
        "player-1-management-id": "0001",
        "player-2-management-id": "0002",
        "player-1-score": 4,
        "player-2-score": 2,
        status: "completed",
      },
    ],
    "rating-state": { version: 1, players: { "0001": { rating: 1510 }, "0002": { rating: 1490 } } },
    statistics: {
      version: 1,
      "generated-at": "2026-11-20T00:00:00Z",
      settings: { tournament: 10, month: 10, cumulative: 10 },
      tournaments: [],
      months: [],
      cumulative: { label: "全期間", parts: [], customs: [] },
    },
  };
}

test("計算済み大会・レート・統計をそのまま受理する", () => {
  const data = fixture();
  assert.deepEqual(JSON.parse(validateSnapshot(data)), data);
});

test("公開用統計にスコアや選手IDを混入させない", () => {
  const data = fixture();
  const result = buildPreviewStatistics(data);
  assert.deepEqual(JSON.parse(result), data.statistics);
  assert.equal(result.includes("player-1-score"), false);
  assert.equal(result.includes("0001"), false);
});

test("確定していない大会は拒否する", () => {
  const data = fixture();
  delete data.tournament["finalized-at"];
  assert.throws(() => validateSnapshot(data), /確定済み大会/);
});

test("大会外の参加者を使う試合は拒否する", () => {
  const data = fixture();
  data.matches[0]["player-2-management-id"] = "9999";
  assert.throws(() => validateSnapshot(data), /参加者/);
});

test("未計算の統計は拒否する", () => {
  const data = fixture();
  delete data.statistics.cumulative;
  assert.throws(() => validateSnapshot(data), /統計/);
});

test("大きすぎるスナップショットは拒否する", () => {
  const data = fixture();
  data.tournament["tournament-name"] = "あ".repeat(800_000);
  assert.throws(() => validateSnapshot(data), /2MiB/);
});


test("大会専用版は全体レート・統計なしで保存でき、旧版も読み取れる", () => {
  const legacy = fixture();
  const slim = { version: 2, tournament: legacy.tournament, matches: legacy.matches };
  assert.deepEqual(JSON.parse(validateTournamentSnapshot(slim)), slim);
  assert.deepEqual(JSON.parse(validateTournamentSnapshot(legacy)), legacy);
  assert.throws(() => validateSnapshot(slim), /不足/);
  assert.throws(() => validateTournamentSnapshot({ ...slim, statistics: legacy.statistics }), /保存項目/);
  assert.throws(() => validateTournamentSnapshot({ ...slim, version: 3 }), /不足/);
  assert.throws(() => validateTournamentSnapshot({ ...slim, matches: [{ ...slim.matches[0], "player-2-management-id": "9999" }] }), /参加者/);
});
