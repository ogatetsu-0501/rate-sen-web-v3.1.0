import { describe, expect, it } from "vitest";
import { solveZeroSumNash } from "../zeroSumNash";

describe("二人ゼロサムゲームの混合ナッシュ均衡", () => {
  it("2×2の非対称ゲームで双方の混合確率と均衡利得を正確に求める", () => {
    // 自分A/B × 相手A/Bの自分勝率[%]。
    // 自分p=(25%,75%)、相手q=(62.5%,37.5%)で均衡値42.5%です。
    const equilibrium = solveZeroSumNash([
      [20, 80],
      [50, 30],
    ]);
    expect(equilibrium).not.toBeNull();
    expect(equilibrium?.["own-probabilities"][0]).toBeCloseTo(0.25, 8);
    expect(equilibrium?.["own-probabilities"][1]).toBeCloseTo(0.75, 8);
    expect(equilibrium?.["opponent-probabilities"][0]).toBeCloseTo(0.625, 8);
    expect(equilibrium?.["opponent-probabilities"][1]).toBeCloseTo(0.375, 8);
    expect(equilibrium?.["own-win-rate"]).toBeCloseTo(42.5, 8);
    expect(equilibrium?.["exploitability-points"]).toBeLessThan(0.00001);
  });

  it("じゃんけん型の3×3ゲームでは均等混合となる", () => {
    const equilibrium = solveZeroSumNash([
      [50, 0, 100],
      [100, 50, 0],
      [0, 100, 50],
    ]);
    expect(equilibrium?.["own-win-rate"]).toBeCloseTo(50, 8);
    for (const probability of equilibrium?.["own-probabilities"] ?? []) {
      expect(probability).toBeCloseTo(1 / 3, 8);
    }
    for (const probability of equilibrium?.["opponent-probabilities"] ?? []) {
      expect(probability).toBeCloseTo(1 / 3, 8);
    }
    expect(equilibrium?.["exploitability-points"]).toBeLessThan(0.00001);
  });

  it("支配戦略がある場合は確率1の純粋戦略として返す", () => {
    const equilibrium = solveZeroSumNash([
      [90, 80],
      [20, 10],
    ]);
    expect(equilibrium?.["own-probabilities"]).toEqual([1, 0]);
    expect(equilibrium?.["opponent-probabilities"]).toEqual([0, 1]);
    expect(equilibrium?.["own-win-rate"]).toBeCloseTo(80, 8);
  });

  it("同率の矩形ゲームでは小さい基底番号を優先する既存結果を保つ", () => {
    const equilibrium = solveZeroSumNash([[40, 40, 40], [40, 40, 40]]);
    expect(equilibrium?.["own-probabilities"]).toEqual([1, 0]);
    expect(equilibrium?.["opponent-probabilities"]).toEqual([1, 0, 0]);
    expect(equilibrium?.["own-win-rate"]).toBe(40);
    expect(equilibrium?.["exploitability-points"]).toBe(0);
  });

  it("同じ利得の候補同士で選択確率を勝手に分配しない", () => {
    const equilibrium = solveZeroSumNash([[20, 80], [20, 80], [50, 30]]);
    expect(equilibrium?.["own-probabilities"][0]).toBeCloseTo(0.25, 8);
    expect(equilibrium?.["own-probabilities"][1]).toBe(0);
    expect(equilibrium?.["own-probabilities"][2]).toBeCloseTo(0.75, 8);
    expect(equilibrium?.["own-win-rate"]).toBeCloseTo(42.5, 8);
  });

  it("108×108のゲームでも数値検証を通過し、確率和が1になる", () => {
    // 固定の擬似乱数を使い、テスト結果が実行環境に依存しないようにします。
    let seed = 7;
    const nextRandom = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const matrix = Array.from({ length: 108 }, () => {
      return Array.from({ length: 108 }, () => nextRandom() * 100);
    });
    const equilibrium = solveZeroSumNash(matrix);
    expect(equilibrium).not.toBeNull();
    expect(equilibrium?.["own-probabilities"]).toHaveLength(108);
    expect(equilibrium?.["opponent-probabilities"]).toHaveLength(108);
    expect(equilibrium?.["own-probabilities"].reduce((sum, probability) => sum + probability, 0))
      .toBeCloseTo(1, 8);
    expect(equilibrium?.["opponent-probabilities"].reduce((sum, probability) => sum + probability, 0))
      .toBeCloseTo(1, 8);
    expect(equilibrium?.["exploitability-points"]).toBeLessThan(0.00001);
  });

  it("勝率0%と100%を有効な利得として扱う", () => {
    expect(solveZeroSumNash([[0]])?.["own-win-rate"]).toBe(0);
    expect(solveZeroSumNash([[100]])?.["own-win-rate"]).toBe(100);
  });

  it("欠損・範囲外・非矩形の勝率行列には結果を返さない", () => {
    expect(solveZeroSumNash([])).toBeNull();
    expect(solveZeroSumNash([[NaN]])).toBeNull();
    expect(solveZeroSumNash([[-1]])).toBeNull();
    expect(solveZeroSumNash([[101]])).toBeNull();
    expect(solveZeroSumNash([[20], [20, 80]])).toBeNull();
  });
});
