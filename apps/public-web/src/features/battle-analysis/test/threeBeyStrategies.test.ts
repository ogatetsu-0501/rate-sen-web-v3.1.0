import { describe, expect, it } from "vitest";
import type { ThreeBeyOrderAnalysis } from "../types";
import { compareThreeBeyStrategies } from "../threeBeyStrategies";

/**
 * 2人がそれぞれ2通りの出し順を持つ小さな勝率行列を作成します。
 *
 *                 相手A   相手B
 * 自分A             20%    80%
 * 自分B             50%    30%
 *
 * 相手がランダムなら自分Aが50%で最適、
 * 自分がランダムなら相手Aが自分の平均勝率35%で最適です。
 */
function sampleAnalysis(): ThreeBeyOrderAnalysis {
  const ownA = [0, 1, 2];
  const ownB = [1, 0, 2];
  const opponentA = [0, 1, 2];
  const opponentB = [2, 0, 1];

  return {
    matchups: [],
    "missing-pair-count": 0,
    "all-rows": [
      { "own-order": ownA, "opponent-order": opponentA, "own-win-rate": 20 },
      { "own-order": ownA, "opponent-order": opponentB, "own-win-rate": 80 },
      { "own-order": ownB, "opponent-order": opponentA, "own-win-rate": 50 },
      { "own-order": ownB, "opponent-order": opponentB, "own-win-rate": 30 },
    ],
    "own-rankings": [
      {
        "own-order": ownA,
        "average-win-rate": 50,
        "worst-win-rate": 20,
        "best-win-rate": 80,
        "worst-opponent-order": opponentA,
        "best-opponent-order": opponentB,
      },
      {
        "own-order": ownB,
        "average-win-rate": 40,
        "worst-win-rate": 30,
        "best-win-rate": 50,
        "worst-opponent-order": opponentB,
        "best-opponent-order": opponentA,
      },
    ],
  };
}

describe("3ベイ出し順の最適/ランダム戦略比較", () => {
  it("相手ランダムに対する自分最適は、相手順全体への平均で選ぶ", () => {
    const result = compareThreeBeyStrategies(sampleAnalysis(), 1);
    expect(result?.["own-optimal-vs-random"]).toEqual({
      "own-order": [0, 1, 2],
      "own-win-rate": 50,
    });
  });

  it("自分ランダムに対する相手最適は、平均の自分勝率を最小にする", () => {
    const result = compareThreeBeyStrategies(sampleAnalysis(), 1);
    expect(result?.["random-vs-opponent-optimal"]).toEqual({
      "opponent-order": [0, 1, 2],
      "own-win-rate": 35,
    });
    expect(result?.["opponent-rankings"].map((item) => item["average-own-win-rate"]))
      .toEqual([35, 55]);
  });

  it("相手最適上位1通りに対しては自分B、上位2通りなら自分Aが最良", () => {
    const single = compareThreeBeyStrategies(sampleAnalysis(), 1);
    expect(single?.["own-optimal-vs-opponent-top"]).toEqual({
      "opponent-count": 1,
      "own-order": [1, 0, 2],
      "own-win-rate": 50,
    });

    const two = compareThreeBeyStrategies(sampleAnalysis(), 2);
    expect(two?.["own-optimal-vs-opponent-top"]).toEqual({
      "opponent-count": 2,
      "own-order": [0, 1, 2],
      "own-win-rate": 50,
    });
  });

  it("mが範囲外なら上限/下限に制限し、欠測行列なら結果を返さない", () => {
    const above = compareThreeBeyStrategies(sampleAnalysis(), 100);
    expect(above?.["own-optimal-vs-opponent-top"]["opponent-count"]).toBe(2);

    const below = compareThreeBeyStrategies(sampleAnalysis(), 0);
    expect(below?.["own-optimal-vs-opponent-top"]["opponent-count"]).toBe(1);

    const incomplete = sampleAnalysis();
    incomplete["all-rows"].pop();
    expect(compareThreeBeyStrategies(incomplete, 1)).toBeNull();
    expect(compareThreeBeyStrategies({
      ...sampleAnalysis(),
      "all-rows": [],
      "own-rankings": [],
    }, 1)).toBeNull();
  });
});
