import { describe, expect, it, vi } from "vitest";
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

describe("3ベイ出し順のナッシュ均衡と対抗戦略", () => {
  it("非対称2×2利得表から双方の混合ナッシュ戦略と均衡値を算出する", () => {
    const result = compareThreeBeyStrategies(sampleAnalysis(), 1);
    expect(result).not.toBeNull();
    expect(result?.equilibrium["own-win-rate"]).toBeCloseTo(42.5, 8);
    expect(result?.equilibrium["own-probabilities"][0]).toBeCloseTo(0.25, 8);
    expect(result?.equilibrium["own-probabilities"][1]).toBeCloseTo(0.75, 8);
    expect(result?.["own-nash-orders"][0].probability).toBeCloseTo(0.75, 8);
    expect(result?.["own-nash-orders"][1].probability).toBeCloseTo(0.25, 8);
    expect(result?.["opponent-nash-orders"][0].probability).toBeCloseTo(0.625, 8);
    expect(result?.["opponent-nash-orders"][1].probability).toBeCloseTo(0.375, 8);
  });

  it("相手ランダム・自分均衡と、自分ランダム・相手均衡の期待勝率を計算する", () => {
    const result = compareThreeBeyStrategies(sampleAnalysis(), 1);
    expect(result?.["own-nash-vs-random"]["own-win-rate"]).toBeCloseTo(42.5, 8);
    expect(result?.["random-vs-opponent-nash"]["own-win-rate"]).toBeCloseTo(42.5, 8);
  });

  it("均衡上位1通りへの最適応答と、上位全件への最適応答を区別する", () => {
    const single = compareThreeBeyStrategies(sampleAnalysis(), 1);
    expect(single?.["own-best-response-vs-opponent-top"]).toEqual({
      "opponent-count": 1,
      "own-order": [1, 0, 2],
      "own-win-rate": 50,
    });

    const both = compareThreeBeyStrategies(sampleAnalysis(), 2);
    expect(both?.["own-best-response-vs-opponent-top"]["opponent-count"]).toBe(2);
    expect(both?.["own-best-response-vs-opponent-top"]["own-win-rate"])
      .toBeCloseTo(42.5, 8);
    expect(both?.["own-best-response-vs-opponent-top"]["own-order"])
      .toEqual([0, 1, 2]);
  });

  it("上位mは均等抽選ではなく、均衡戦略の確率比を維持する", () => {
    const result = compareThreeBeyStrategies(sampleAnalysis(), 2);
    // 相手の採用確率は62.5%と37.5%。
    // 自分Aなら20×0.625 + 80×0.375 = 42.5%。
    expect(result?.["own-best-response-vs-opponent-top"]["own-win-rate"])
      .toBeCloseTo(42.5, 8);
  });

  it("mの境界を制限し、行列の重複・不足時は結果を返さない", () => {
    const above = compareThreeBeyStrategies(sampleAnalysis(), 100);
    expect(above?.["own-best-response-vs-opponent-top"]["opponent-count"]).toBe(2);

    const below = compareThreeBeyStrategies(sampleAnalysis(), 0);
    expect(below?.["own-best-response-vs-opponent-top"]["opponent-count"]).toBe(1);

    const incomplete = sampleAnalysis();
    incomplete["all-rows"].pop();
    expect(compareThreeBeyStrategies(incomplete, 1)).toBeNull();

    const duplicate = sampleAnalysis();
    duplicate["all-rows"][0] = duplicate["all-rows"][1];
    expect(compareThreeBeyStrategies(duplicate, 1)).toBeNull();
  });
});

it("均衡確率が許容差以下の出し順は複製せず、表示する出し順は元データから独立させる", () => {
  const analysis = sampleAnalysis();
  const solved = compareThreeBeyStrategies(analysis, 1);
  if (!solved) throw new Error("合成の均衡を取得できません");
  const droppedOwn = analysis["own-rankings"][0]["own-order"];
  const keptOwn = analysis["own-rankings"][1]["own-order"];
  const droppedOpponent = analysis["all-rows"][1]["opponent-order"];
  const droppedScans = [droppedOwn, droppedOpponent].map(order => vi.spyOn(order, Symbol.iterator));
  const equilibrium = {
    ...solved.equilibrium,
    "own-probabilities": [1e-8, 1 - 1e-8],
    "opponent-probabilities": [1, 0],
  };

  const result = compareThreeBeyStrategies(analysis, 2, equilibrium);
  expect(result?.["own-nash-orders"]).toEqual([{ order: keptOwn, probability: 1 - 1e-8 }]);
  expect(result?.["own-nash-orders"][0].order).not.toBe(keptOwn);
  expect(result?.["opponent-nash-orders"]).toEqual([{ order: [0, 1, 2], probability: 1 }]);
  expect(result?.["own-best-response-vs-opponent-top"]).toEqual({
    "opponent-count": 1, "own-order": keptOwn, "own-win-rate": 50,
  });
  for (const scan of droppedScans) expect(scan).not.toHaveBeenCalled();
});
