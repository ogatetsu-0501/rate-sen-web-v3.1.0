export const INITIAL_RATING = 1500;
export const INITIAL_DEVIATION = 350;
export const INITIAL_VOLATILITY = 0.06;

/** 未参加選手の初期状態を、ブラウザと公開APIで共通化します。 */
export function createInitialRatingState() {
  return { rating: INITIAL_RATING, deviation: INITIAL_DEVIATION, volatility: INITIAL_VOLATILITY, "absence-count": 0 };
}
