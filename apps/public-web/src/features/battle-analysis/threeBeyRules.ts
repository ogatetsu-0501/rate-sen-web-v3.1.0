/** 両者とも1巡で3ベイを1回ずつ使用する。 */
export const THREE_BEY_DECK_SIZE = 3;
export const THREE_BEY_PLAYER_SIDES = ["own", "opponent"] as const;
export const THREE_BEY_MATCHUP_COUNT = THREE_BEY_DECK_SIZE ** THREE_BEY_PLAYER_SIDES.length;

export const MIN_THREE_BEY_TARGET_POINTS = 1;
export const MAX_THREE_BEY_TARGET_POINTS = 4;
export const DEFAULT_THREE_BEY_TARGET_POINTS = MAX_THREE_BEY_TARGET_POINTS;

export function isSupportedThreeBeyTarget(targetPoints: number | null): targetPoints is number {
  return targetPoints !== null && Number.isInteger(targetPoints)
    && targetPoints >= MIN_THREE_BEY_TARGET_POINTS
    && targetPoints <= MAX_THREE_BEY_TARGET_POINTS;
}

/** 最小の1点ずつで競った場合の、決着までの最大試合数。 */
export function maxThreeBeyMatchCount(targetPoints: number): number {
  return (targetPoints - 1) * THREE_BEY_PLAYER_SIDES.length + 1;
}
