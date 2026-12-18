import { easeInOutCubic, getContinuousSpinDegrees, timelineProgress } from "./openingPhysics";
import {
  SPLIT_Y_FINAL_CENTER_X,
  SPLIT_Y_RETURN_START_MS,
  SPLIT_Y_RIGHT_CENTER_X,
  SPLIT_Y_RIGHT_IMPACT_MS,
  SPLIT_Y_SPIN_ROTATIONS,
  SPLIT_Y_START_CENTER_X,
  SPLIT_Y_START_MS,
  SPLIT_Y_STOP_MS,
} from "./openingTimeline";

function getSplitYSpinDegrees(elapsedMs: number): number {
  return getContinuousSpinDegrees(elapsedMs, {
    startMs: SPLIT_Y_START_MS,
    stopMs: SPLIT_Y_STOP_MS,
    rotations: SPLIT_Y_SPIN_ROTATIONS,
  });
}

export function getSplitYMotion(elapsedMs: number) {
  const spinDegrees = getSplitYSpinDegrees(elapsedMs);
  if (elapsedMs < SPLIT_Y_START_MS) {
    return {
      isVisible: false,
      centerX: SPLIT_Y_START_CENTER_X,
      tiltDegrees: 8,
      spinDegrees,
      direction: 0,
    };
  }

  if (elapsedMs <= SPLIT_Y_RIGHT_IMPACT_MS) {
    const progress = easeInOutCubic(timelineProgress(elapsedMs, SPLIT_Y_START_MS, SPLIT_Y_RIGHT_IMPACT_MS));
    return {
      isVisible: true,
      centerX: SPLIT_Y_START_CENTER_X + (SPLIT_Y_RIGHT_CENTER_X - SPLIT_Y_START_CENTER_X) * progress,
      tiltDegrees: 9,
      spinDegrees,
      direction: 1,
    };
  }

  if (elapsedMs < SPLIT_Y_RETURN_START_MS) {
    // 右端衝突直後の1〜2フレームで傾きだけを反転します。
    // 回転角は別計算なので、この切り替え中も同じ方向へ回り続けます。
    const turnProgress = timelineProgress(
      elapsedMs,
      SPLIT_Y_RIGHT_IMPACT_MS,
      SPLIT_Y_RETURN_START_MS,
    );
    return {
      isVisible: true,
      centerX: SPLIT_Y_RIGHT_CENTER_X,
      tiltDegrees: 9 + (-8 - 9) * turnProgress,
      spinDegrees,
      direction: -1,
    };
  }

  if (elapsedMs <= SPLIT_Y_STOP_MS) {
    const progress = easeInOutCubic(timelineProgress(elapsedMs, SPLIT_Y_RETURN_START_MS, SPLIT_Y_STOP_MS));
    return {
      isVisible: true,
      centerX: SPLIT_Y_RIGHT_CENTER_X + (SPLIT_Y_FINAL_CENTER_X - SPLIT_Y_RIGHT_CENTER_X) * progress,
      tiltDegrees: -8 * (1 - progress),
      spinDegrees,
      direction: -1,
    };
  }

  return {
    isVisible: true,
    centerX: SPLIT_Y_FINAL_CENTER_X,
    tiltDegrees: 0,
    spinDegrees,
    direction: 0,
  };
}
