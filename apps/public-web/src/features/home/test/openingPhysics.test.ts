import { describe, expect, it } from "vitest";
import {
  advancePinnedRotation,
  applyAngularImpulse,
  createPinnedRotationBody,
  getContinuousSpinDegrees,
  getHorizontalImpactShakeX,
  getSmashMotion,
  normalizeToNearestRotation,
  timelineProgress,
} from "../openingPhysics";

describe("openingPhysics", () => {
  it("固定文字は衝突後に右回転し、減衰しながら360度の倍数へ戻ろうとする", () => {
    const body = createPinnedRotationBody();
    applyAngularImpulse(body, 36);

    for (let frame = 0; frame < 180; frame += 1) {
      advancePinnedRotation(body, 1 / 60);
    }

    expect(body.angleRadians).toBeGreaterThan(Math.PI * 2);
    expect(Math.abs(normalizeToNearestRotation(body.angleRadians))).toBeLessThan(Math.PI);
  });

  it("タイムライン進捗は0〜1へ制限する", () => {
    expect(timelineProgress(50, 100, 200)).toBe(0);
    expect(timelineProgress(150, 100, 200)).toBe(0.5);
    expect(timelineProgress(250, 100, 200)).toBe(1);
  });

  it("分割Yは右端衝突前後で一度も逆回転せず、停止時だけ正面へ揃う", () => {
    const options = {
      startMs: 620,
      stopMs: 2800,
      rotations: 18,
    };
    const sampledDegrees = [1480, 1500, 1512, 1524, 1600, 2200, 2790, 2800].map(
      (elapsedMs) => getContinuousSpinDegrees(elapsedMs, options),
    );

    for (let index = 1; index < sampledDegrees.length; index += 1) {
      expect(sampledDegrees[index]).toBeGreaterThan(sampledDegrees[index - 1]);
    }
    expect(sampledDegrees.at(-1)).toBe(18 * 360);
  });

  it("右端衝突の横揺れは初撃が最大で、左右に反動しながら0へ収束する", () => {
    const maxAmplitude = 30;
    const initial = getHorizontalImpactShakeX(0, maxAmplitude);
    const rebound = getHorizontalImpactShakeX(0.12, maxAmplitude);
    const settled = getHorizontalImpactShakeX(1, maxAmplitude);

    expect(initial).toBeCloseTo(maxAmplitude, 8);
    expect(rebound).toBeLessThan(0);
    expect(settled).toBeCloseTo(0, 8);
  });

  it("白Yはスマッシュ終端で小さくなって透明になる", () => {
    const endMotion = getSmashMotion(1);
    expect(endMotion.scale).toBeLessThan(0.1);
    expect(endMotion.opacity).toBe(0);
    expect(endMotion.translateXViewportWidth).toBeGreaterThan(60);
  });
});
