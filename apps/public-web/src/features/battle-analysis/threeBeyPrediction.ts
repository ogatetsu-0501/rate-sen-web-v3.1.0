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

/** 1〜4pt先取に対応します。1ptずつ進んだ場合の最大試合数は2N-1です。 */
const MIN_THREE_BEY_TARGET_POINTS = 1;
export const MAX_THREE_BEY_TARGET_POINTS = 4;
const DEFAULT_THREE_BEY_TARGET_POINTS = 4;

export function isSupportedThreeBeyTarget(targetPoints: number | null): targetPoints is number {
  return targetPoints !== null && Number.isInteger(targetPoints)
    && targetPoints >= MIN_THREE_BEY_TARGET_POINTS
    && targetPoints <= MAX_THREE_BEY_TARGET_POINTS;
}

const PERMUTATIONS: readonly (readonly number[])[] = [
  [0, 1, 2], [0, 2, 1], [1, 0, 2],
  [1, 2, 0], [2, 0, 1], [2, 1, 0],
];

/**
 * 3種類を1巡で使い切り、次の巡で順番を選び直します。
 * 最後の巡は必要試合数ぶんだけ切り出すため、同じ実戦順の重複を数えません。
 */
export function generateThreeBeyOrders(targetPoints: number): number[][] {
  if (!isSupportedThreeBeyTarget(targetPoints)) {
    return [];
  }
  const maxMatches = targetPoints * 2 - 1;
  let orders: number[][] = [[]];
  for (let offset = 0; offset < maxMatches; offset += 3) {
    const remaining = Math.min(3, maxMatches - offset);
    const prefixes = new Map<string, number[]>();
    for (const permutation of PERMUTATIONS) {
      const prefix = permutation.slice(0, remaining);
      prefixes.set(prefix.join("-"), prefix);
    }
    const nextOrders: number[][] = [];
    for (const order of orders) {
      for (const prefix of prefixes.values()) {
        nextOrders.push([...order, ...prefix]);
      }
    }
    orders = nextOrders;
  }
  return orders;
}

/** 従来の4pt先取呼び出し向け互換ラッパーです。 */
export function generateSevenMatchOrders(): number[][] {
  return generateThreeBeyOrders(DEFAULT_THREE_BEY_TARGET_POINTS);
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
        let points = 2;
        if (event.finish === "spin") points = 1;
        else if (event.finish === "extreme") points = 3;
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
 * 得点状態を1〜4pt先取まで遷移させ、決着した試合以降を計算対象から除外します。
 * 1シュート1〜3点の実測分布を使用し、最大2N-1試合で必ず決着します。
 */
export function predictSevenMatchWinRate(
  ownOrder: readonly number[],
  opponentOrder: readonly number[],
  matrix: readonly (readonly (PointOutcomeProbabilities | null)[])[],
  targetPoints = DEFAULT_THREE_BEY_TARGET_POINTS,
): number | null {
  if (!isSupportedThreeBeyTarget(targetPoints)) {
    return null;
  }
  const maxMatches = targetPoints * 2 - 1;
  if (ownOrder.length !== maxMatches || opponentOrder.length !== maxMatches) {
    return null;
  }

  const target = targetPoints;
  let scores = Array.from({ length: target }, () => Array<number>(target).fill(0));
  scores[0][0] = 1;
  let winRate = 0;

  for (let round = 0; round < maxMatches; round += 1) {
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
 * 対応する全出し順を計算し、相手の出し順を等確率とした平均勝率で並べます。
 * 最悪／最良の相手順も併記し、未計測カードは推定で埋めません。
 */
export function analyzeThreeBeyOrders(
  matchups: readonly MatchupPointDistribution[],
  targetPoints = DEFAULT_THREE_BEY_TARGET_POINTS,
): ThreeBeyOrderAnalysis {
  if (!isSupportedThreeBeyTarget(targetPoints)) {
    return { "matchups": [...matchups], "all-rows": [], "own-rankings": [], "missing-pair-count": 9 };
  }
  const missingPairCount = matchups.reduce((count, entry) => count + (entry.probabilities ? 0 : 1), 0);
  if (matchups.length !== 9 || missingPairCount) {
    return { "matchups": [...matchups], "all-rows": [], "own-rankings": [], "missing-pair-count": missingPairCount };
  }

  const matrix: (PointOutcomeProbabilities | null)[][] = Array.from(
    { length: 3 }, () => Array<PointOutcomeProbabilities | null>(3).fill(null),
  );
  for (const entry of matchups) {
    matrix[entry["own-index"]][entry["opponent-index"]] = entry.probabilities;
  }

  const orders = generateThreeBeyOrders(targetPoints);
  const allRows: ThreeBeyOrderRow[] = [];
  const ownRankings: ThreeBeyOwnRanking[] = [];
  for (const ownOrder of orders) {
    let total = 0;
    let worstRate = Infinity;
    let bestRate = -Infinity;
    let worstOrder: readonly number[] = [];
    let bestOrder: readonly number[] = [];
    for (const opponentOrder of orders) {
      const rate = predictSevenMatchWinRate(ownOrder, opponentOrder, matrix, targetPoints);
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
