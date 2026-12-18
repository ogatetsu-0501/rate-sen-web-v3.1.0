import type {
  ThreeBeyMixedOrder,
  ThreeBeyOrderAnalysis,
  ThreeBeyStrategyComparison,
  ZeroSumNashEquilibrium,
} from "./types";
import { solveZeroSumNash } from "./zeroSumNash";

const NASH_SUPPORT_TOLERANCE = 1e-8;

/** 同じベイ順を比較するためのキーです。 */
function orderKey(order: readonly number[]): string {
  return order.join("-");
}

/**
 * 二者の全出し順の勝率表から、重複のない利得行列を構築します。
 * 不完全・重複した組み合わせがある場合は均衡を計算しません。
 */
function buildPayoffMatrix(analysis: ThreeBeyOrderAnalysis): {
  "own-orders": number[][];
  "opponent-orders": number[][];
  matrix: number[][];
} | null {
  const ownOrders = analysis["own-rankings"].map((entry) => entry["own-order"]);
  const opponentByKey = new Map<string, number[]>();
  for (const row of analysis["all-rows"]) {
    opponentByKey.set(orderKey(row["opponent-order"]), row["opponent-order"]);
  }
  const opponentOrders = [...opponentByKey.values()].sort((left, right) => {
    return orderKey(left).localeCompare(orderKey(right));
  });
  const ownIndexByKey = new Map(ownOrders.map((order, index) => [orderKey(order), index]));
  const opponentIndexByKey = new Map(opponentOrders.map((order, index) => [orderKey(order), index]));
  const isFullMatrix = !!ownOrders.length
    && !!opponentOrders.length
    && ownOrders.length === ownIndexByKey.size
    && analysis["all-rows"].length === ownOrders.length * opponentOrders.length;
  if (!isFullMatrix) {
    return null;
  }

  const matrix = Array.from({ length: ownOrders.length }, () => {
    return Array<number>(opponentOrders.length).fill(NaN);
  });
  for (const row of analysis["all-rows"]) {
    const ownIndex = ownIndexByKey.get(orderKey(row["own-order"]));
    const opponentIndex = opponentIndexByKey.get(orderKey(row["opponent-order"]));
    if (ownIndex === undefined || opponentIndex === undefined) {
      return null;
    }
    const hasDuplicate = Number.isFinite(matrix[ownIndex][opponentIndex]);
    if (hasDuplicate) {
      return null;
    }
    matrix[ownIndex][opponentIndex] = row["own-win-rate"];
  }
  const hasMissingPayoff = matrix.some((row) => row.some((value) => !Number.isFinite(value)));
  if (hasMissingPayoff) {
    return null;
  }
  return { "own-orders": ownOrders, "opponent-orders": opponentOrders, matrix };
}

/** 均衡の正の採用確率だけを表示し、採用確率の大きい順に並べます。 */
function mixedOrders(
  orders: readonly (readonly number[])[],
  probabilities: readonly number[],
): ThreeBeyMixedOrder[] {
  const supported: ThreeBeyMixedOrder[] = [];
  orders.forEach((order, index) => {
    const probability = probabilities[index];
    if (probability > NASH_SUPPORT_TOLERANCE) {
      supported.push({ order: [...order], probability });
    }
  });
  return supported.sort((left, right) => {
    const probabilityDifference = right.probability - left.probability;
    return probabilityDifference || orderKey(left.order).localeCompare(orderKey(right.order));
  });
}

/**
 * 自分がナッシュ均衡、相手が完全ランダムの勝率と、
 * 自分が完全ランダム、相手がナッシュ均衡の勝率を求めます。
 *
 * 相手の均衡上位m件に対する最適応答では、上位m件の元の採用確率の
 * 比率を維持して正規化します（均等にはしません）。
 * これによりmがサポート全体を覆ったときは、均衡利得へ一致します。
 */
export function compareThreeBeyStrategies(
  analysis: ThreeBeyOrderAnalysis,
  requestedOpponentCount: number,
  previousEquilibrium?: ZeroSumNashEquilibrium,
): ThreeBeyStrategyComparison | null {
  const payoff = buildPayoffMatrix(analysis);
  if (!payoff) {
    return null;
  }
  const { matrix } = payoff;
  // 上位mだけを変える場合は、計算済みの均衡を再利用します。
  // 均衡計算は行列全体に依存するため、同じ分析結果からのみ渡してください。
  const equilibrium: ZeroSumNashEquilibrium | null =
    previousEquilibrium ?? solveZeroSumNash(matrix);
  if (!equilibrium) {
    return null;
  }

  const ownMixed = mixedOrders(payoff["own-orders"], equilibrium["own-probabilities"]);
  const opponentMixed = mixedOrders(payoff["opponent-orders"], equilibrium["opponent-probabilities"]);
  if (!ownMixed.length || !opponentMixed.length) {
    return null;
  }

  // 相手の均等ランダム戦略に、自分の均衡混合戦略を当てた勝率です。
  const ownNashVsRandom = matrix.reduce((sum, row, ownIndex) => {
    const rowMean = row.reduce((total, value) => total + value, 0) / row.length;
    return sum + rowMean * equilibrium["own-probabilities"][ownIndex];
  }, 0);

  // 自分の均等ランダム戦略に、相手の均衡混合戦略を当てた勝率です。
  const randomVsOpponentNash = equilibrium["opponent-probabilities"].reduce(
    (sum, probability, opponentIndex) => {
      const columnMean = matrix.reduce((total, row) => total + row[opponentIndex], 0)
        / matrix.length;
      return sum + probability * columnMean;
    },
    0,
  );

  const opponentCount = Math.min(
    opponentMixed.length,
    Math.max(1, Math.trunc(requestedOpponentCount) || 1),
  );
  const opponentIndexByKey = new Map(payoff["opponent-orders"].map((order, index) => {
    return [orderKey(order), index];
  }));
  const selectedColumns: number[] = [];
  let probabilityTotal = 0;
  for (let index = 0; index < opponentCount; index += 1) {
    const entry = opponentMixed[index];
    const matrixIndex = opponentIndexByKey.get(orderKey(entry.order));
    if (matrixIndex === undefined) return null;
    probabilityTotal += entry.probability;
    selectedColumns.push(matrixIndex);
  }

  let bestRate = -Infinity;
  let bestOrder: number[] = [];
  for (let ownIndex = 0; ownIndex < payoff["own-orders"].length; ownIndex += 1) {
    let ownRate = 0;
    for (let index = 0; index < selectedColumns.length; index += 1) {
      ownRate += matrix[ownIndex][selectedColumns[index]] * opponentMixed[index].probability / probabilityTotal;
    }
    // 浮動小数点の丸め誤差で、ほぼ同率の出し順が入れ替わることを防ぎます。
    if (ownRate > bestRate + 1e-8) {
      bestRate = ownRate;
      bestOrder = payoff["own-orders"][ownIndex];
    }
  }

  return {
    equilibrium,
    "own-nash-orders": ownMixed,
    "opponent-nash-orders": opponentMixed,
    "own-nash-vs-random": { "own-win-rate": ownNashVsRandom },
    "random-vs-opponent-nash": { "own-win-rate": randomVsOpponentNash },
    "own-best-response-vs-opponent-top": {
      "opponent-count": opponentCount,
      "own-order": bestOrder,
      "own-win-rate": bestRate,
    },
  };
}
