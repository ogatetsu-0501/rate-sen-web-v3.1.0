import { describe, expect, it } from "vitest";
import type { PointOutcomeProbabilities, MatchupPointDistribution } from "../types";
import {
  analyzeThreeBeyOrders,
  generateSevenMatchOrders,
  generateThreeBeyOrders,
  predictSevenMatchWinRate,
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
    // 出し順数から双方の組み合わせを求め、固定の旧定数に依存しないようにします。
    expect(orders.length ** 2).toBe(11664);
  });

  it("1〜4pt先取の試合数と全出し順件数を生成する", () => {
    const scenarios = [
      { target: 1, matches: 1, orders: 3, combinations: 9 },
      { target: 2, matches: 3, orders: 6, combinations: 36 },
      { target: 3, matches: 5, orders: 36, combinations: 1296 },
      { target: 4, matches: 7, orders: 108, combinations: 11664 },
    ];
    for (const scenario of scenarios) {
      const orders = generateThreeBeyOrders(scenario.target);
      expect(orders).toHaveLength(scenario.orders);
      expect(orders.every((order) => order.length === scenario.matches)).toBe(true);
      expect(new Set(orders.map((order) => order.join(","))).size).toBe(scenario.orders);
      expect(orders.length ** 2).toBe(scenario.combinations);
    }
  });

  it("1〜4pt先取の全出し順と全得点分岐を計算する", () => {
    const matchups = makeNineMatchups([0.5, 0, 0, 0.5, 0, 0]);
    for (const target of [1, 2, 3, 4]) {
      const calculated = analyzeThreeBeyOrders(matchups, target);
      const orders = generateThreeBeyOrders(target);
      expect(calculated["all-rows"]).toHaveLength(orders.length ** 2);
      expect(calculated["own-rankings"]).toHaveLength(orders.length);
      expect(calculated["all-rows"][0]["own-win-rate"]).toBeCloseTo(50, 8);
    }
  });

  it("目標点を超える勝利の枝は即座に終了し、以後の対戦結果に依存しない", () => {
    // 先頭で自分が3点を取って2pt先取に勝つ場合、残り2試合は評価しません。
    const first: PointOutcomeProbabilities = [0, 0, 1, 0, 0, 0];
    const opponent: PointOutcomeProbabilities = [0, 0, 0, 0, 0, 1];
    const matrix = Array.from({ length: 3 }, () =>
      Array.from({ length: 3 }, () => opponent),
    );
    matrix[0][0] = first;
    const winRate = predictSevenMatchWinRate([0, 1, 2], [0, 1, 2], matrix, 2);
    expect(winRate).toBe(100);
  });

  it("枝分かれの全列挙と同じ確率で途中決着を集約する", () => {
    // 2pt先取、1点勝負のみ：最初の2連勝か、2戦後1-1からの最終勝利で決着します。
    const p = 0.6;
    const q = 1 - p;
    const expected = (p * p + 2 * p * q * p) * 100;
    const distribution: PointOutcomeProbabilities = [p, 0, 0, q, 0, 0];
    const matrix = Array.from({ length: 3 }, () =>
      Array.from({ length: 3 }, () => distribution),
    );
    expect(predictSevenMatchWinRate([0, 1, 2], [0, 1, 2], matrix, 2))
      .toBeCloseTo(expected, 8);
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
