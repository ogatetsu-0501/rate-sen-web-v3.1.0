import { describe, expect, it, vi } from "vitest";
import { STATISTICS_PART_TYPE_IDS } from "@shared/constants";
import type { PartsData } from "@shared/types";
import { getMatchingServerEvents } from "../battleAnalysis";
import type { PointOutcomeProbabilities, MatchupPointDistribution, BattleAnalysisBatch, BattleEvent } from "../types";
import {
  analyzeThreeBeyOrders,
  buildThreeBeyMatchups,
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

  it.each([1, 2, 3, 4])("%ipt先取で6種類の得点分岐を直接列挙した勝率と一致する", (target) => {
    const maxMatches = 2 * target - 1;
    const ownOrder = [0, 1, 2, 1, 0, 2, 0].slice(0, maxMatches);
    const opponentOrder = [2, 0, 1, 2, 1, 0, 1].slice(0, maxMatches);
    const matrix = Array.from({ length: 3 }, (_, own) => Array.from({ length: 3 }, (_, opponent) => {
      const w = (own * 2 + opponent + 1) / 64;
      return [w, 2 * w, w, 0.5 - w, 0.375 - 2 * w, 0.125 - w] as PointOutcomeProbabilities;
    }));
    const visit = (round: number, ownScore: number, opponentScore: number, chance: number): number => {
      if (ownScore >= target) return chance;
      if (opponentScore >= target || round >= maxMatches) return 0;
      return matrix[ownOrder[round]][opponentOrder[round]].reduce((sum, probability, outcome) => {
        const points = outcome % 3 + 1;
        return sum + visit(round + 1, ownScore + (outcome < 3 ? points : 0),
          opponentScore + (outcome >= 3 ? points : 0), chance * probability);
      }, 0);
    };
    expect(predictSevenMatchWinRate(ownOrder, opponentOrder, matrix, target)).toBe(visit(0, 0, 0, 1) * 100);
  });

  it("早い試合で決着する場合も、対戦順に未計測のカードがあれば推定を返さない", () => {
    const first: PointOutcomeProbabilities = [0, 0, 1, 0, 0, 0];
    const matrix: (PointOutcomeProbabilities | null)[][] = Array.from({ length: 3 },
      () => Array.from({ length: 3 }, () => first));
    matrix[2][2] = null;
    expect(predictSevenMatchWinRate([0, 1, 2], [0, 1, 2], matrix, 2)).toBeNull();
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


it("9カードの投稿を一巡して集計し、同一構成と逆順を含む結果が個別照合と一致する", () => {
  const ids = STATISTICS_PART_TYPE_IDS;
  const parts: PartsData = {
    version: 1, "updated-at": "", categories: [],
    parts: ([
      ["ratchet", ids.ratchet], ["bit", ids.bit],
      ...Array.from({ length: 298 }, (_, i) => [`blade-${i}`, ids.blade]),
    ]).map(([id, type]) => ({ "part-id": id, "part-name-id": id, "type-id": type, name: id, enabled: true })),
  };
  const bey = (n: number) => ({ parts: [`blade-${n}`, "ratchet", "bit"] });
  const beys = [bey(0), bey(1), bey(2), bey(3), bey(999)];
  const own = beys.slice(0, 3);
  const opponent = [beys[1], beys[0], beys[4]];
  const finishes = ["spin", "over", "burst", "extreme", "invalid"] as const;
  const batches: BattleAnalysisBatch[] = Array.from({ length: 96 }, (_, i) => ({
    version: 1, "created-at": "", "owner-id": "synthetic",
    "left-bey": beys[i % 4], "right-bey": beys[Math.floor(i / 4) % 4],
    events: Array.from({ length: 50 }, (_, j) => ({
      side: (i + j * 3) % 7 < 2 ? "left" : "right",
      finish: finishes[(i + j) % finishes.length],
    } as BattleEvent)),
  }));
  const expected = own.flatMap((left, i) => opponent.map((right, j) => {
    const events = getMatchingServerEvents(batches, left, right, parts, "blade-ratchet-bit");
    const counts = [0, 0, 0, 0, 0, 0];
    for (const event of events) {
      const outcome = event.finish === "spin" ? 0 : event.finish === "extreme" ? 2 : 1;
      counts[outcome + (event.side === "left" ? 0 : 3)]++;
    }
    return {
      "own-index": i, "opponent-index": j, "sample-count": events.length,
      probabilities: events.length ? counts.map(count => count / events.length) : null,
    };
  }));
  const readParts = vi.spyOn(parts.parts, "map");
  const readBatches = vi.spyOn(batches, Symbol.iterator);
  try {
    const actual = buildThreeBeyMatchups(own, opponent, batches, parts);
    expect(actual).toEqual(expected);
    expect(actual.filter(row => row.probabilities === null)).toHaveLength(3);
    expect(actual.find(row => row["own-index"] === 0 && row["opponent-index"] === 1)?.["sample-count"]).toBe(240);
    expect(readParts).toHaveBeenCalledTimes(1);
    expect(readBatches).toHaveBeenCalledTimes(1);
  } finally {
    readParts.mockRestore();
    readBatches.mockRestore();
  }
});
