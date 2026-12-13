import { expect, it } from "vitest";
import { getSplitYMotion } from "../openingSplitYMotion";
import {
  SPLIT_Y_FINAL_CENTER_X,
  SPLIT_Y_RETURN_START_MS,
  SPLIT_Y_RIGHT_CENTER_X,
  SPLIT_Y_RIGHT_IMPACT_MS,
  SPLIT_Y_SPIN_ROTATIONS,
  SPLIT_Y_START_CENTER_X,
  SPLIT_Y_START_MS,
  SPLIT_Y_STOP_MS,
} from "../openingTimeline";

it("出現前、右端、帰着後で表示、傾きと進行方向を切り替える", () => {
  expect(getSplitYMotion(SPLIT_Y_START_MS - 1)).toMatchObject({
    isVisible: false, centerX: SPLIT_Y_START_CENTER_X, spinDegrees: 0, direction: 0,
  });
  expect(getSplitYMotion(SPLIT_Y_START_MS)).toMatchObject({
    isVisible: true, centerX: SPLIT_Y_START_CENTER_X, spinDegrees: 0, direction: 1,
  });
  expect(getSplitYMotion(SPLIT_Y_RIGHT_IMPACT_MS)).toMatchObject({
    centerX: SPLIT_Y_RIGHT_CENTER_X, tiltDegrees: 9, direction: 1,
  });
  expect(getSplitYMotion(SPLIT_Y_RETURN_START_MS)).toMatchObject({
    centerX: SPLIT_Y_RIGHT_CENTER_X, tiltDegrees: -8, direction: -1,
  });
  const parked = getSplitYMotion(SPLIT_Y_STOP_MS + 1);
  expect(parked).toMatchObject({ isVisible: true, centerX: SPLIT_Y_FINAL_CENTER_X, tiltDegrees: 0, direction: 0 });
  expect(parked.spinDegrees).toBe(360 * SPLIT_Y_SPIN_ROTATIONS);
});

it("衝突して横移動を反転しても回転は逆向きに飛ばない", () => {
  const atImpact = getSplitYMotion(SPLIT_Y_RIGHT_IMPACT_MS);
  const turn = getSplitYMotion((SPLIT_Y_RIGHT_IMPACT_MS + SPLIT_Y_RETURN_START_MS) / 2);
  const returnMotion = getSplitYMotion(SPLIT_Y_RETURN_START_MS + 1);
  expect(turn.centerX).toBe(atImpact.centerX);
  expect(turn.tiltDegrees).toBeCloseTo(0.5);
  expect(turn.spinDegrees).toBeGreaterThan(atImpact.spinDegrees);
  expect(returnMotion.spinDegrees).toBeGreaterThan(turn.spinDegrees);
  expect(returnMotion.centerX).toBeGreaterThan(SPLIT_Y_FINAL_CENTER_X);
  expect(returnMotion.centerX).toBeLessThan(turn.centerX);
});
