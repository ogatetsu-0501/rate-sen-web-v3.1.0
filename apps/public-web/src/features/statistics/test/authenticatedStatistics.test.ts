import { describe, expect, it, vi } from "vitest";
import {
  buildFeatureOptions,
  buildRatingRange,
  buildStatisticsPerspectiveMatches,
  filterMatchesByFeature,
  filterReferenceMatches,
  summarizeComparisonMatches,
} from "../authenticatedStatistics";

import { parts, tournament } from "./fixtures/authenticatedStatistics";

describe("authenticatedStatistics", () => {
  it("大会開始時レート1500以上を既定比較帯として絞り込める", () => {
    const matches = buildStatisticsPerspectiveMatches([tournament]);
    expect(matches).toHaveLength(2);
    expect(matches.find((row) => row.actorId === "p1")?.actorStartRating).toBe(1600);
    expect(matches.find((row) => row.actorId === "p2")?.actorStartRating).toBe(1500);

    const range = buildRatingRange(1500, null);
    expect(range.label).toBe("1500以上");
    const reference = filterReferenceMatches(matches, "p1", range);
    expect(reference.map((row) => row.actorId)).toEqual(["p2"]);
  });

  it("得点・失点・得失点差を同じ試合集合から集計する", () => {
    const matches = buildStatisticsPerspectiveMatches([tournament]);
    const p1Summary = summarizeComparisonMatches(matches.filter((row) => row.actorId === "p1"));

    expect(p1Summary.winRate).toBe(100);
    expect(p1Summary.averagePointsFor).toBe(4);
    expect(p1Summary.averagePointsAgainst).toBe(2);
    expect(p1Summary.averagePointDifference).toBe(2);
  });

  it("勝敗が混ざる比較でも0点を含め、空の比較ではすべて0を返す", () => {
    const [base] = buildStatisticsPerspectiveMatches([tournament]);
    const matches = Object.freeze([
      { ...base, isWin: true, pointsFor: 4, pointsAgainst: 1 },
      { ...base, isWin: false, pointsFor: 0, pointsAgainst: 3 },
      { ...base, isWin: true, pointsFor: 3, pointsAgainst: 2 },
    ]);
    expect(summarizeComparisonMatches(matches)).toEqual({
      matches: 3, wins: 2, losses: 1, winRate: 66.7,
      averagePointsFor: 2.3, averagePointsAgainst: 2, averagePointDifference: 0.3,
    });
    expect(summarizeComparisonMatches([])).toEqual({
      matches: 0, wins: 0, losses: 0, winRate: 0,
      averagePointsFor: 0, averagePointsAgainst: 0, averagePointDifference: 0,
    });
  });

  it("登録デッキに含む完成カスタムを同じキーで比較できる", () => {
    const matches = buildStatisticsPerspectiveMatches([tournament]);
    const ownMatches = matches.filter((row) => row.actorId === "p1");
    const options = buildFeatureOptions(ownMatches, parts, "blade-ratchet-bit");

    expect(options).toHaveLength(1);
    expect(options[0].name).toBe("Blade A / R1 / Bit A");
    expect(filterMatchesByFeature(matches, parts, "blade-ratchet-bit", options[0].key)).toHaveLength(2);
  });

  it("同じ登録デッキの分類とパーツ索引を再利用し、重複パーツ構成・欠損・試合順を維持する", () => {
    const [left, right] = buildStatisticsPerspectiveMatches([tournament]);
    const readParts = vi.fn(() => ["b1", "r1", "t1"]);
    const sharedDeck = [Object.defineProperty({ parts: ["b1"] }, "parts", { get: readParts }),
      { parts: ["b1", "r1", "t1"] }, { parts: ["unknown"] }];
    const matches = [
      { ...right, matchId: "first", beys: sharedDeck },
      { ...left, matchId: "missing", beys: [] },
      { ...left, matchId: "second", beys: sharedDeck },
      { ...left, matchId: "replacement", beys: [{ parts: ["b1"] }] },
    ];
    const readCatalog = vi.fn(() => parts.parts);
    const catalog = Object.defineProperty({ ...parts }, "parts", { get: readCatalog });

    expect(buildFeatureOptions(matches, catalog, "blade-ratchet-bit")).toEqual([
      { key: "b1|ratchet|r1|bit|t1", name: "Blade A / R1 / Bit A", matches: 2 },
    ]);
    expect(readCatalog).toHaveBeenCalledTimes(1);
    expect(readParts).toHaveBeenCalledTimes(1);
    expect(filterMatchesByFeature(matches, catalog, "blade-ratchet-bit", "b1|ratchet|r1|bit|t1")
      .map(({ matchId }) => matchId)).toEqual(["first", "second"]);
    expect(readCatalog).toHaveBeenCalledTimes(2);
    expect(readParts).toHaveBeenCalledTimes(2);
  });
});
