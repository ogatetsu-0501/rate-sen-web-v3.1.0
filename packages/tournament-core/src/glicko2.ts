import {
  CONVERGENCE_EPSILON,
  INITIAL_DEVIATION,
  INITIAL_RATING,
  INITIAL_VOLATILITY,
  MAX_DEVIATION,
  RATING_SCALE,
  VOLATILITY_TAU,
} from "@shared/constants";
import type { RatingState } from "@shared/types";

export interface OpponentResult {
  "match-id": string;
  "opponent-id": string;
  "opponent-rating": number;
  "opponent-deviation": number;
  score: number;
}

export interface GlickoUpdate {
  state: RatingState;
  /** RD上限適用前の終了RD。試合別変動の復元に使用します。 */
  "contribution-deviation": number;
  "raw-contributions": Record<string, number>;
  "rating-contributions": Record<string, number>;
}

/** 初期状態を都度生成し、参照共有による意図しない変更を防ぎます。 */
export function createInitialRatingState(): RatingState {
  return {
    rating: INITIAL_RATING,
    deviation: INITIAL_DEVIATION,
    volatility: INITIAL_VOLATILITY,
    "absence-count": 0,
  };
}

function g(deviation: number): number {
  return 1 / Math.sqrt(1 + (3 * deviation * deviation) / (Math.PI * Math.PI));
}

function expectedScore(
  rating: number,
  opponentRating: number,
  opponentDeviation: number,
): number {
  const exponent = -g(opponentDeviation) * (rating - opponentRating);
  return 1 / (1 + Math.exp(exponent));
}

function volatilityFunction(
  value: number,
  deviation: number,
  variance: number,
  delta: number,
  volatility: number,
): number {
  const expValue = Math.exp(value);
  const numerator = expValue * (
    delta * delta - deviation * deviation - variance - expValue
  );
  const denominator = 2 * (
    deviation * deviation + variance + expValue
  ) ** 2;
  const volatilityPenalty = (
    value - Math.log(volatility * volatility)
  ) / (VOLATILITY_TAU ** 2);
  return numerator / denominator - volatilityPenalty;
}

function calculateNewVolatility(
  deviation: number,
  variance: number,
  delta: number,
  volatility: number,
): number {
  const initialValue = Math.log(volatility * volatility);
  let lowerValue = initialValue;
  let upperValue: number;

  const hasLargeDelta = delta * delta > deviation * deviation + variance;
  if (hasLargeDelta) {
    upperValue = Math.log(delta * delta - deviation * deviation - variance);
  } else {
    let step = 1;
    upperValue = initialValue - step * VOLATILITY_TAU;
    let upperResult = volatilityFunction(
      upperValue,
      deviation,
      variance,
      delta,
      volatility,
    );
    while (upperResult < 0) {
      step += 1;
      upperValue = initialValue - step * VOLATILITY_TAU;
      upperResult = volatilityFunction(
        upperValue,
        deviation,
        variance,
        delta,
        volatility,
      );
    }
  }

  let lowerResult = volatilityFunction(
    lowerValue,
    deviation,
    variance,
    delta,
    volatility,
  );
  let upperResult = volatilityFunction(
    upperValue,
    deviation,
    variance,
    delta,
    volatility,
  );

  while (Math.abs(upperValue - lowerValue) > CONVERGENCE_EPSILON) {
    const nextValue = lowerValue + (
      (lowerValue - upperValue) * lowerResult
    ) / (upperResult - lowerResult);
    const nextResult = volatilityFunction(
      nextValue,
      deviation,
      variance,
      delta,
      volatility,
    );

    const hasSameSign = nextResult * upperResult > 0;
    if (hasSameSign) {
      lowerResult /= 2;
    } else {
      lowerValue = upperValue;
      lowerResult = upperResult;
    }

    upperValue = nextValue;
    upperResult = nextResult;
  }

  return Math.exp(lowerValue / 2);
}

/** 1大会を1期間としてGlicko-2状態を更新します。 */
export function updateRating(
  state: RatingState,
  results: OpponentResult[],
): GlickoUpdate {
  const internalRating = (state.rating - INITIAL_RATING) / RATING_SCALE;
  const internalDeviation = state.deviation / RATING_SCALE;

  if (!results.length) {
    const preDeviation = Math.sqrt(
      internalDeviation ** 2 + state.volatility ** 2,
    );
    return {
      state: {
        rating: state.rating,
        deviation: Math.min(preDeviation * RATING_SCALE, MAX_DEVIATION),
        volatility: state.volatility,
        "absence-count": state["absence-count"],
      },
      "contribution-deviation": preDeviation * RATING_SCALE,
      "raw-contributions": {},
      "rating-contributions": {},
    };
  }

  let varianceDenominator = 0;
  let scoreSum = 0;
  const rawContributions: Record<string, number> = {};

  for (const result of results) {
    const opponentRating = (
      result["opponent-rating"] - INITIAL_RATING
    ) / RATING_SCALE;
    const opponentDeviation = result["opponent-deviation"] / RATING_SCALE;
    const gValue = g(opponentDeviation);
    const expected = expectedScore(
      internalRating,
      opponentRating,
      opponentDeviation,
    );
    const rawScore = gValue * (result.score - expected);
    varianceDenominator += gValue * gValue * expected * (1 - expected);
    scoreSum += rawScore;
    rawContributions[result["match-id"]] = rawScore;
  }

  const variance = 1 / varianceDenominator;
  const delta = variance * scoreSum;
  const nextVolatility = calculateNewVolatility(
    internalDeviation,
    variance,
    delta,
    state.volatility,
  );
  const preDeviation = Math.sqrt(
    internalDeviation ** 2 + nextVolatility ** 2,
  );
  const nextInternalDeviation = 1 / Math.sqrt(
    1 / (preDeviation ** 2) + 1 / variance,
  );
  const nextInternalRating = internalRating + (
    nextInternalDeviation ** 2 * scoreSum
  );
  const contributionScale = RATING_SCALE * nextInternalDeviation ** 2;
  const ratingContributions = Object.fromEntries(
    Object.entries(rawContributions).map(([matchId, rawContribution]) => [
      matchId,
      contributionScale * rawContribution,
    ]),
  );

  return {
    state: {
      rating: INITIAL_RATING + RATING_SCALE * nextInternalRating,
      deviation: Math.min(RATING_SCALE * nextInternalDeviation, MAX_DEVIATION),
      volatility: nextVolatility,
      "absence-count": state["absence-count"],
    },
    "contribution-deviation": RATING_SCALE * nextInternalDeviation,
    "raw-contributions": rawContributions,
    "rating-contributions": ratingContributions,
  };
}

/** 確定済みの終了RDから試合別寄与度を再現します。
 * 上限適用前の終了RDを使用し、経過日数補正やVolatilityの再計算は行いません。
 */
export function restoreMatchRatingContributions(
  rating: number,
  finalDeviation: number,
  results: OpponentResult[],
): Record<string, number> {
  const internalRating = (rating - INITIAL_RATING) / RATING_SCALE;
  const scale = RATING_SCALE * (finalDeviation / RATING_SCALE) ** 2;
  return Object.fromEntries(results.map(result => {
    const opponentRating = (result["opponent-rating"] - INITIAL_RATING) / RATING_SCALE;
    const opponentDeviation = result["opponent-deviation"] / RATING_SCALE;
    const expected = expectedScore(internalRating, opponentRating, opponentDeviation);
    return [result["match-id"], scale * (g(opponentDeviation) * (result.score - expected))];
  }));
}
