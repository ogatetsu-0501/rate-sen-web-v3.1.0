import type { BeyDefinition, PartsData } from "@shared/types";
import { createBeyFeatureReader } from "@public/lib/beyFeatures";
import type {
  BattleAnalysisBatch,
  MatchupPointDistribution,
  PointOutcomeProbabilities,
  ThreeBeyOrderAnalysis,
  ThreeBeyOrderRow,
  ThreeBeyOwnRanking,
} from "./types";
import { FINISH_POINTS, isValidBattleEvent } from "./battleAnalysis";

import {
  DEFAULT_THREE_BEY_TARGET_POINTS,
  isSupportedThreeBeyTarget,
  maxThreeBeyMatchCount,
  THREE_BEY_DECK_SIZE,
  THREE_BEY_MATCHUP_COUNT,
} from "./threeBeyRules";

// 決まり手の点数は1〜3点。デッキにあるベイの数とは別の規則です。
const POINT_OUTCOMES_PER_SIDE = 3;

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
  const maxMatches = maxThreeBeyMatchCount(targetPoints);
  let orders: number[][] = [[]];
  for (let offset = 0; offset < maxMatches; offset += THREE_BEY_DECK_SIZE) {
    const remaining = Math.min(THREE_BEY_DECK_SIZE, maxMatches - offset);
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
  if (!ownBeys.length || !opponentBeys.length) return [];
  const readFeature = createBeyFeatureReader(parts);
  const keyOf = (bey: BeyDefinition) => readFeature(bey, "blade-ratchet-bit")?.key;
  const ownKeys = ownBeys.map(keyOf);
  const opponentKeys = opponentBeys.map(keyOf);
  type MatchupCounts = { count: number; outcomes: PointOutcomeProbabilities };
  const byPair = new Map<string, Map<string, MatchupCounts>>();
  for (const ownKey of ownKeys) {
    if (!ownKey || byPair.has(ownKey)) continue;
    const byOpponent = new Map<string, MatchupCounts>();
    for (const opponentKey of opponentKeys) {
      if (opponentKey && !byOpponent.has(opponentKey)) {
        byOpponent.set(opponentKey, { count: 0, outcomes: [0, 0, 0, 0, 0, 0] });
      }
    }
    if (byOpponent.size) byPair.set(ownKey, byOpponent);
  }

  for (const batch of byPair.size ? batches : []) {
    const left = keyOf(batch["left-bey"]);
    const right = keyOf(batch["right-bey"]);
    if (!left || !right) continue;
    const direct = byPair.get(left)?.get(right);
    // 同じ構成同士は投稿どおりの左右で扱い、反転して二重に足さない。
    const reversed = left === right ? undefined : byPair.get(right)?.get(left);
    if (!direct && !reversed) continue;
    for (const event of batch.events) {
      if (!isValidBattleEvent(event)) continue;
      const pointIndex = FINISH_POINTS[event.finish] - 1;
      const isFromLeft = event.side === "left";
      if (direct) {
        direct.count += 1;
        direct.outcomes[pointIndex + (isFromLeft ? 0 : POINT_OUTCOMES_PER_SIDE)] += 1;
      }
      if (reversed) {
        reversed.count += 1;
        reversed.outcomes[pointIndex + (isFromLeft ? POINT_OUTCOMES_PER_SIDE : 0)] += 1;
      }
    }
  }

  return ownKeys.flatMap((ownKey, ownIndex) => {
    const byOpponent = ownKey ? byPair.get(ownKey) : undefined;
    return opponentKeys.map((opponentKey, opponentIndex) => {
      const tally = opponentKey ? byOpponent?.get(opponentKey) : undefined;
      return {
        "own-index": ownIndex,
        "opponent-index": opponentIndex,
        "sample-count": tally?.count ?? 0,
        probabilities: tally?.count
          ? tally.outcomes.map(count => count / tally.count) as PointOutcomeProbabilities
          : null,
      };
    });
  });
}

// 決着しなかった状態は次の試合へ移し、先取した枝だけを勝率へ加えます。
function advanceScoreDistribution(
  scores: readonly (readonly number[])[],
  next: number[][],
  distribution: PointOutcomeProbabilities,
  target: number,
  winRate: number,
): number {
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
        const isOwnWin = index < POINT_OUTCOMES_PER_SIDE;
        const points = index % POINT_OUTCOMES_PER_SIDE + 1;
        const nextOwnScore = ownScore + (isOwnWin ? points : 0);
        const nextOpponentScore = opponentScore + (isOwnWin ? 0 : points);
        if (nextOwnScore >= target) {
          winRate += outcomeChance;
          continue;
        }
        if (nextOpponentScore < target) {
          next[nextOwnScore][nextOpponentScore] += outcomeChance;
        }
      }
    }
  }
  return winRate;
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
  const maxMatches = maxThreeBeyMatchCount(targetPoints);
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
    winRate = advanceScoreDistribution(scores, next, distribution, target, winRate);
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
    return { "matchups": [...matchups], "all-rows": [], "own-rankings": [], "missing-pair-count": THREE_BEY_MATCHUP_COUNT };
  }
  const missingPairCount = matchups.reduce((count, entry) => count + (entry.probabilities ? 0 : 1), 0);
  if (matchups.length !== THREE_BEY_MATCHUP_COUNT || missingPairCount) {
    return { "matchups": [...matchups], "all-rows": [], "own-rankings": [], "missing-pair-count": missingPairCount };
  }

  const matrix: (PointOutcomeProbabilities | null)[][] = Array.from(
    { length: THREE_BEY_DECK_SIZE },
    () => Array<PointOutcomeProbabilities | null>(THREE_BEY_DECK_SIZE).fill(null),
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
        return { "matchups": [...matchups], "all-rows": [], "own-rankings": [], "missing-pair-count": THREE_BEY_MATCHUP_COUNT };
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
