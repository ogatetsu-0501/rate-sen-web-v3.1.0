import type { BeyDefinition, PartsData } from "@shared/types";
import type {
  BattleAnalysisBatch,
  MatchupPointDistribution,
  PointOutcomeProbabilities,
  ThreeBeyOrderAnalysis,
  ThreeBeyOrderRow,
  ThreeBeyOwnRanking,
} from "./types";
import { getMatchingServerEvents } from "./battleAnalysis";

/** 4pt先取なら、全試合が1ptで進んでも7試合目までに必ず勝敗が決まります。 */
export const THREE_BEY_TARGET_POINTS = 4;
export const THREE_BEY_MAX_MATCHES = THREE_BEY_TARGET_POINTS * 2 - 1;
export const THREE_BEY_ORDER_COUNT = 108;
export const THREE_BEY_COMBINATION_COUNT = THREE_BEY_ORDER_COUNT ** 2;

const PERMUTATIONS: readonly (readonly number[])[] = [
  [0, 1, 2], [0, 2, 1], [1, 0, 2],
  [1, 2, 0], [2, 0, 1], [2, 1, 0],
];

/**
 * 3試合で3種類すべてを使い切り、次の3試合は改めて並び替えます。
 * 最後の7試合目は3巡目の最初の1ベイだけが必要なので、6×6×3=108通りです。
 */
export function generateSevenMatchOrders(): number[][] {
  const orders: number[][] = [];
  for (const first of PERMUTATIONS) {
    for (const second of PERMUTATIONS) {
      for (let last = 0; last < 3; last += 1) {
        orders.push([...first, ...second, last]);
      }
    }
  }
  return orders;
}

/** 通常の2ベイ検証投稿を利用し、1・2・3点ごとの6事象の頻度を集計します。 */
export function buildThreeBeyMatchups(
  ownBeys: readonly BeyDefinition[],
  opponentBeys: readonly BeyDefinition[],
  batches: readonly BattleAnalysisBatch[],
  parts: PartsData,
): MatchupPointDistribution[] {
  const matchups: MatchupPointDistribution[] = [];
  for (let ownIndex = 0; ownIndex < ownBeys.length; ownIndex += 1) {
    for (let opponentIndex = 0; opponentIndex < opponentBeys.length; opponentIndex += 1) {
      const events = getMatchingServerEvents(
        batches,
        ownBeys[ownIndex],
        opponentBeys[opponentIndex],
        parts,
        "blade-ratchet-bit",
      );
      const counts: PointOutcomeProbabilities = [0, 0, 0, 0, 0, 0];
      for (const event of events) {
        const points = event.finish === "spin" ? 1 : event.finish === "extreme" ? 3 : 2;
        const offset = event.side === "left" ? 0 : 3;
        counts[offset + points - 1] += 1;
      }
      const probabilities: PointOutcomeProbabilities | null = events.length
        ? counts.map((count) => count / events.length) as PointOutcomeProbabilities
        : null;
      matchups.push({
        "own-index": ownIndex,
        "opponent-index": opponentIndex,
        "sample-count": events.length,
        probabilities,
      });
    }
  }
  return matchups;
}

/**
 * 一戦の得点分布から点数状態を遷移させ、7試合の終了までに自分が4ptに達する確率を求めます。
 * 4pt到達時点で打ち切るため、勝利後の余計な対戦は計算しません。
 */
export function predictSevenMatchWinRate(
  ownOrder: readonly number[],
  opponentOrder: readonly number[],
  matrix: readonly (readonly (PointOutcomeProbabilities | null)[])[],
): number | null {
  if (ownOrder.length !== THREE_BEY_MAX_MATCHES || opponentOrder.length !== THREE_BEY_MAX_MATCHES) {
    return null;
  }

  const target = THREE_BEY_TARGET_POINTS;
  let scores = Array.from({ length: target }, () => Array<number>(target).fill(0));
  scores[0][0] = 1;
  let winRate = 0;

  for (let round = 0; round < THREE_BEY_MAX_MATCHES; round += 1) {
    const ownIndex = ownOrder[round];
    const opponentIndex = opponentOrder[round];
    const distribution = matrix[ownIndex]?.[opponentIndex];
    if (!distribution) {
      return null;
    }
    const next = Array.from({ length: target }, () => Array<number>(target).fill(0));
    for (let ownScore = 0; ownScore < target; ownScore += 1) {
      for (let opponentScore = 0; opponentScore < target; opponentScore += 1) {
        const stateChance = scores[ownScore][opponentScore];
        if (!stateChance) {
          continue;
        }
        for (let index = 0; index < distribution.length; index += 1) {
          const outcomeChance = stateChance * distribution[index];
          if (!outcomeChance) {
            continue;
          }
          const isOwnWin = index < 3;
          const points = index % 3 + 1;
          const nextOwnScore = ownScore + (isOwnWin ? points : 0);
          const nextOpponentScore = opponentScore + (isOwnWin ? 0 : points);
          if (nextOwnScore >= target) {
            winRate += outcomeChance;
          } else if (nextOpponentScore < target) {
            next[nextOwnScore][nextOpponentScore] += outcomeChance;
          }
        }
      }
    }
    scores = next;
  }
  return Math.min(1, Math.max(0, winRate)) * 100;
}

/**
 * 全11,664通りを計算し、相手の108通りを等確率と仮定した平均勝率で
 * 自分の108通りをランキングします。最悪/最良の相手順も併記します。
 */
export function analyzeThreeBeyOrders(matchups: readonly MatchupPointDistribution[]): ThreeBeyOrderAnalysis {
  const missingPairCount = matchups.filter((entry) => !entry.probabilities).length;
  if (matchups.length !== 9 || missingPairCount) {
    return { "matchups": [...matchups], "all-rows": [], "own-rankings": [], "missing-pair-count": missingPairCount };
  }

  const matrix: (PointOutcomeProbabilities | null)[][] = Array.from(
    { length: 3 }, () => Array<PointOutcomeProbabilities | null>(3).fill(null),
  );
  for (const entry of matchups) {
    matrix[entry["own-index"]][entry["opponent-index"]] = entry.probabilities;
  }

  const orders = generateSevenMatchOrders();
  const allRows: ThreeBeyOrderRow[] = [];
  const ownRankings: ThreeBeyOwnRanking[] = [];
  for (const ownOrder of orders) {
    let total = 0;
    let worstRate = Infinity;
    let bestRate = -Infinity;
    let worstOrder: readonly number[] = [];
    let bestOrder: readonly number[] = [];
    for (const opponentOrder of orders) {
      const rate = predictSevenMatchWinRate(ownOrder, opponentOrder, matrix);
      if (rate === null) {
        return { "matchups": [...matchups], "all-rows": [], "own-rankings": [], "missing-pair-count": 9 };
      }
      allRows.push({
        "own-order": ownOrder,
        "opponent-order": opponentOrder,
        "own-win-rate": rate,
      });
      total += rate;
      if (rate < worstRate) {
        worstRate = rate;
        worstOrder = opponentOrder;
      }
      if (rate > bestRate) {
        bestRate = rate;
        bestOrder = opponentOrder;
      }
    }
    ownRankings.push({
      "own-order": ownOrder,
      "average-win-rate": total / orders.length,
      "worst-win-rate": worstRate,
      "best-win-rate": bestRate,
      "worst-opponent-order": [...worstOrder],
      "best-opponent-order": [...bestOrder],
    });
  }

  allRows.sort((left, right) => right["own-win-rate"] - left["own-win-rate"]);
  ownRankings.sort((left, right) => right["average-win-rate"] - left["average-win-rate"]);
  return {
    "matchups": [...matchups],
    "all-rows": allRows,
    "own-rankings": ownRankings,
    "missing-pair-count": 0,
  };
}
