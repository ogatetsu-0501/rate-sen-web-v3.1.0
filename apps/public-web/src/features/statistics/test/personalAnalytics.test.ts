import { describe, expect, it } from "vitest";
import type { PartsData } from "@shared/types";
import type {
  PersonalAnalyticsData,
  PersonalAnalyticsFilters,
  PersonalFeatureTrend,
} from "../types/personalAnalyticsType";
import {
  buildPersonalAnalyticsMatches,
  buildPersonalFeatureTrends,
  splitPersonalFeatureTrends,
  buildPersonalOpponentSummaries,
  filterPersonalAnalyticsMatches,
  summarizePersonalAnalytics,
} from "../personalAnalytics";

const parts: PartsData = {
  version: 1,
  "updated-at": "",
  categories: [
    { "type-id": "Bl", name: "ブレード", "sort-order": 1, enabled: true },
    { "type-id": "Ra", name: "ラチェット", "sort-order": 2, enabled: true },
    { "type-id": "Bi", name: "ビット", "sort-order": 3, enabled: true },
  ],
  parts: [
    { "part-id": "Bl-0001", "type-id": "Bl", "part-name-id": "0001", name: "ブレードA", enabled: true },
    { "part-id": "Bl-0002", "type-id": "Bl", "part-name-id": "0002", name: "ブレードB", enabled: true },
    { "part-id": "Ra-0001", "type-id": "Ra", "part-name-id": "0001", name: "ラチェット1", enabled: true },
    { "part-id": "Ra-0002", "type-id": "Ra", "part-name-id": "0002", name: "ラチェット2", enabled: true },
    { "part-id": "Bi-0001", "type-id": "Bi", "part-name-id": "0001", name: "ビット1", enabled: true },
    { "part-id": "Bi-0002", "type-id": "Bi", "part-name-id": "0002", name: "ビット2", enabled: true },
  ],
};

function personalData(): PersonalAnalyticsData {
  return {
    playerId: "0001",
    tournaments: [{
      index: {
        "tournament-id": "t-1",
        "tournament-name": "大会1",
        "held-on": "2026-10-01",
        month: "2026-10",
        "participant-ids": ["0001", "0002", "0003"],
        "top-four": [],
      },
      publicData: {
        "tournament-name": "大会1",
        "held-on": "2026-10-01",
        "participant-ids": ["0001", "0002", "0003"],
        "preliminary-league-count": 1,
        "preliminary-match-count": 2,
        "finals-advance-mode": "standard",
        "preliminary-groups": { A: ["0001", "0002", "0003"] },
        "group-janken-orders": {},
        "confirmed-preliminary-rankings": {},
        "preliminary-finalized-at": "",
        "placement-player-ids": [],
        matches: [
          {
            "match-id": "m-1",
            "player-1-id": "0001",
            "player-2-id": "0002",
            phase: "qualifying",
            group: "A",
            round: "予選総当たり",
            "match-order": 1,
            "is-forfeit": false,
          },
          {
            "match-id": "m-2",
            "player-1-id": "0001",
            "player-2-id": "0003",
            phase: "final",
            group: "",
            round: "決勝",
            "match-order": 2,
            "is-forfeit": false,
          },
          {
            "match-id": "m-forfeit",
            "player-1-id": "0001",
            "player-2-id": "0002",
            phase: "qualifying",
            group: "A",
            round: "予選総当たり",
            "match-order": 3,
            "is-forfeit": true,
          },
        ],
        ratings: [
          { "player-id": "0002", rating: 1520, "rating-change": 20 },
          { "player-id": "0003", rating: 1690, "rating-change": -10 },
        ],
        "finalized-at": "2026-10-01T10:00:00Z",
        "created-at": "2026-10-01T00:00:00Z",
        "updated-at": "2026-10-01T10:00:00Z",
        revision: 1,
      },
      privateData: {
        results: {
          "m-1": [4, 2],
          "m-2": [1, 4],
          "m-forfeit": [4, 0],
        },
        "bey-entries": {
          "0001": [
            { parts: ["Bl-0001", "Ra-0001", "Bi-0001"] },
            { parts: ["Bl-0002", "Ra-0002", "Bi-0002"] },
          ],
          "0002": [
            { parts: ["Bl-0001", "Ra-0001", "Bi-0001"] },
          ],
          "0003": [
            { parts: ["Bl-0002", "Ra-0002", "Bi-0002"] },
          ],
        },
      },
    }],
  };
}

const baseFilters: PersonalAnalyticsFilters = {
  tournamentId: "",
  phase: "all",
  from: "",
  to: "",
  ratingPreset: "all",
  ratingMin: null,
  ratingMax: null,
};

describe("personal analytics", () => {
  it("不戦試合を除外し、大会開始レートを大会後レート-変動で算出する", () => {
    const matches = buildPersonalAnalyticsMatches(personalData());
    expect(matches).toHaveLength(2);
    expect(matches.find((row) => row.opponentId === "0002")?.opponentStartRating).toBe(1500);
    expect(matches.find((row) => row.opponentId === "0003")?.opponentStartRating).toBe(1700);
  });

  it("同じ相手のレートが複数あっても従来通り先頭を使い、欠損は未測定にする", () => {
    const data = personalData();
    const tournament = data.tournaments.at(0);
    if (!tournament) throw new Error("大会サンプルがありません");
    tournament.publicData.ratings = [
      { "player-id": "0002", rating: 1520, "rating-change": 20 },
      { "player-id": "0002", rating: 1800, "rating-change": 10 },
    ];
    expect(buildPersonalAnalyticsMatches(data).map(({ matchId, opponentStartRating }) =>
      [matchId, opponentStartRating],
    )).toEqual([["m-2", null], ["m-1", 1500]]);
  });

  it("レート帯・試合区分をメモリ上で絞り込みできる", () => {
    const matches = buildPersonalAnalyticsMatches(personalData());
    const filtered = filterPersonalAnalyticsMatches(matches, {
      ...baseFilters,
      phase: "qualifying",
      ratingPreset: "1500-1599",
    });
    expect(filtered.map((row) => row.matchId)).toEqual(["m-1"]);
  });

  it("レート帯の境界直前と境界値を隣の帯に分け、未計測とカスタム範囲を維持する", () => {
    const [sample] = buildPersonalAnalyticsMatches(personalData());
    const ratings = [0, 1399.99, 1400, 1499.99, 1500, 1599.99, 1600, 1699.99, 1700, null];
    const matches = ratings.map(opponentStartRating => ({ ...sample, opponentStartRating }));

    const cases = [
      ["under-1400", [0, 1399.99]],
      ["1400-1499", [1400, 1499.99]],
      ["1500-1599", [1500, 1599.99]],
      ["1600-1699", [1600, 1699.99]],
      ["1700-plus", [1700]],
      ["unrated", [null]],
      ["all", ratings],
      ["custom", [1499.99, 1500]],
    ] as const;
    for (const [ratingPreset, expected] of cases) {
      expect(filterPersonalAnalyticsMatches(matches, {
        ...baseFilters, ratingPreset, ratingMin: 1499.99, ratingMax: 1500,
      }).map(row => row.opponentStartRating)).toEqual(expected);
    }
  });

  it("レートの欠損だけを集計から除き、0と無試合を区別する", () => {
    const matches = buildPersonalAnalyticsMatches(personalData()).map((row) => ({
      ...row,
      opponentStartRating: row.isWin ? 0 : null,
    }));
    expect(summarizePersonalAnalytics(matches)).toEqual({
      matches: 2, wins: 1, losses: 1, winRate: 50,
      averageOpponentRating: 0, ratedMatches: 1, pointsFor: 5, pointsAgainst: 6,
    });
    expect(summarizePersonalAnalytics([])).toEqual({
      matches: 0, wins: 0, losses: 0, winRate: 0,
      averageOpponentRating: null, ratedMatches: 0, pointsFor: 0, pointsAgainst: 0,
    });
  });

  it("相手構成と自分構成の傾向差、対戦相手別H2Hを集計する", () => {
    const matches = buildPersonalAnalyticsMatches(personalData());
    const summary = summarizePersonalAnalytics(matches);
    expect(summary.winRate).toBe(50);

    const opponentTrends = buildPersonalFeatureTrends(
      matches,
      parts,
      "opponent",
      "blade-ratchet-bit",
      1,
      summary.winRate,
    );
    expect(opponentTrends).toHaveLength(2);
    expect(opponentTrends.at(0)?.delta).toBe(-50);
    expect(opponentTrends.at(-1)?.delta).toBe(50);

    const ownTrends = buildPersonalFeatureTrends(
      matches,
      parts,
      "own",
      "blade",
      2,
      summary.winRate,
    );
    expect(ownTrends.every((row) => row.matches === 2)).toBe(true);

    const opponents = buildPersonalOpponentSummaries(matches);
    expect(opponents).toHaveLength(2);
    expect(opponents.find((row) => row.opponentId === "0002")?.wins).toBe(1);
    expect(opponents.find((row) => row.opponentId === "0003")?.losses).toBe(1);
  });

  it("最低試合数を厳密に適用し、NaNで未評価の行も追加しない", () => {
    const matches = buildPersonalAnalyticsMatches(personalData());
    for (const threshold of [matches.length + 1, Number.NaN]) {
      expect(buildPersonalFeatureTrends(matches, parts, "own", "blade", threshold, 50)).toEqual([]);
    }
  });

  it("同じ相手との試合は新しい日付順、同じ日の試合は元の順で返す", () => {
    const sample = buildPersonalAnalyticsMatches(personalData())[0];
    const fixtures = [
      { ...sample, matchId: "old", heldOn: "2026-09-30" },
      { ...sample, matchId: "same-1", heldOn: "2026-10-01" },
      { ...sample, matchId: "same-2", heldOn: "2026-10-01" },
    ];
    const [opponent] = buildPersonalOpponentSummaries(fixtures);
    expect(opponent.meetings.map(match => match.matchId)).toEqual(["same-1", "same-2", "old"]);
    expect(fixtures.map(match => match.matchId)).toEqual(["old", "same-1", "same-2"]);
  });
});

it("傾向の上限・同点時の順序・未評価除外を従来の選び方と一致させる", () => {
  for (const source of ["own", "opponent"] as const) {
    for (let scenario = 0; scenario < 64; scenario++) {
      const rows: PersonalFeatureTrend[] = Array.from({ length: scenario }, (_, i) => {
        const matches = 1 + ((i * 13 + scenario) % 7);
        const delta = i % 17 === 0 ? Number.NaN : ((i * 5 + scenario) % 13) - 6;
        return { key: String(i), name: String(i), type: "blade", source, matches, wins: 1,
          losses: matches - 1, winRate: 100 / matches, delta };
      });
      const snapshot = structuredClone(rows);
      expect(splitPersonalFeatureTrends(rows)).toEqual({
        higher: rows.filter(row => row.delta > 0)
          .sort((left, right) => right.delta - left.delta || right.matches - left.matches).slice(0, 8),
        lower: rows.filter(row => row.delta < 0).slice(0, 8),
      });
      expect(rows).toEqual(snapshot);
    }
  }
});
