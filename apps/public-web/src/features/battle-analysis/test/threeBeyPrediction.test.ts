import { describe, expect, it } from "vitest";
import type { PointOutcomeProbabilities, MatchupPointDistribution } from "../types";
import {
  analyzeThreeBeyOrders,
  generateSevenMatchOrders,
  predictSevenMatchWinRate,
  THREE_BEY_COMBINATION_COUNT,
} from "../threeBeyPrediction";

function makeNineMatchups(probabilities: PointOutcomeProbabilities | null): MatchupPointDistribution[] {
  return Array.from({ length: 9 }, (_, index) => ({
    "own-index": Math.floor(index / 3),
    "opponent-index": index % 3,
    "sample-count": probabilities ? 50 : 0,
    probabilities,
  }));
}

describe("3ベイ4pt先取の出し順・勝率予測", () => {
  it("各3ベイを使い切る108通りを7試合ぶん生成する", () => {
    const orders = generateSevenMatchOrders();
    expect(orders).toHaveLength(108);
    expect(new Set(orders.map((order) => order.join(","))).size).toBe(108);
    for (const order of orders) {
      expect(order).toHaveLength(7);
      expect([...order.slice(0, 3)].sort()).toEqual([0, 1, 2]);
      expect([...order.slice(3, 6)].sort()).toEqual([0, 1, 2]);
      expect([0, 1, 2]).toContain(order[6]);
    }
    expect(THREE_BEY_COMBINATION_COUNT).toBe(11664);
  });

  it("1点ずつ取り合った場合は7戦目まで計算し、最終的に勝敗が必ず確定する", () => {
    const first: PointOutcomeProbabilities = [0.5, 0, 0, 0.5, 0, 0];
    const matrix = Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => first));
    const order = [0, 1, 2, 1, 2, 0, 2];
    const rate = predictSevenMatchWinRate(order, order, matrix);
    expect(rate).toBeCloseTo(50, 9);
  });

  it("一方が100%勝利するモデルなら、全対戦順で100%となる", () => {
    const results = analyzeThreeBeyOrders(makeNineMatchups([1, 0, 0, 0, 0, 0]));
    expect(results["missing-pair-count"]).toBe(0);
    expect(results["all-rows"]).toHaveLength(11664);
    expect(results["own-rankings"]).toHaveLength(108);
    expect(results["all-rows"].every((row) => row["own-win-rate"] === 100)).toBe(true);
    expect(results["own-rankings"].every((row) => row["average-win-rate"] === 100)).toBe(true);
  });

  it("9カードのうち1カードでも実測がなければ勝率を作らない", () => {
    const matchups = makeNineMatchups([0, 1, 0, 0, 0, 0]);
    matchups[4].probabilities = null;
    matchups[4]["sample-count"] = 0;
    const results = analyzeThreeBeyOrders(matchups);
    expect(results["missing-pair-count"]).toBe(1);
    expect(results["all-rows"]).toHaveLength(0);
    expect(results["own-rankings"]).toHaveLength(0);
  });

  it("対戦の勝率がカード別に違えば出し順で平均勝率が異なる", () => {
    const matchups = makeNineMatchups([0.5, 0, 0, 0.5, 0, 0]);
    matchups[0].probabilities = [0.95, 0, 0, 0.05, 0, 0];
    matchups[3].probabilities = [0.05, 0, 0, 0.95, 0, 0];
    const results = analyzeThreeBeyOrders(matchups);
    expect(results["own-rankings"]).toHaveLength(108);
    const highest = results["own-rankings"].at(0);
    const lowest = results["own-rankings"].at(-1);
    expect(highest?.["average-win-rate"]).toBeGreaterThan(lowest?.["average-win-rate"] ?? 100);
  });
});
