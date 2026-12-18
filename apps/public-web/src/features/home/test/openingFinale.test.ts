import { expect, it } from "vitest";
import { updateOpeningFinale } from "../openingFinale";

function setup() {
  const letter = document.createElement("div");
  const splitY = document.createElement("div");
  const yellow = document.createElement("div");
  const lightning = document.createElement("div");
  const apply = (ms: number) => updateOpeningFinale(ms, {
    "letter-b": letter, "letter-e-left": null, "letter-r": null,
    "letter-a": null, "letter-t": null, "letter-e-right": null,
  }, splitY, [null, yellow], lightning);
  return { letter, splitY, yellow, lightning, apply };
}

it("点灯前は黄色だけを隠し、点灯後は3種類のレイヤーを別々に明滅させる", () => {
  const { letter, splitY, yellow, lightning, apply } = setup();
  expect(apply(3149)).toBe(0);
  expect([letter.style.opacity, splitY.style.opacity, yellow.style.opacity, lightning.style.opacity]).toEqual(["", "", "0", ""]);
  expect(apply(3150)).toBe(0);
  expect([letter.style.opacity, splitY.style.opacity, yellow.style.opacity, lightning.style.opacity]).toEqual(["0.06", "0.06", "0", "1"]);
  expect(apply(3242)).toBe(0);
  expect([letter.style.opacity, splitY.style.opacity, yellow.style.opacity, lightning.style.opacity]).toEqual(["0.04", "0.04", "0.86", "0.08"]);
});

it("全面暗転の前後で表示順と黒マスクの境界を維持する", () => {
  const { letter, splitY, yellow, lightning, apply } = setup();
  expect(apply(3820)).toBe(0);
  expect([letter.style.opacity, splitY.style.opacity, yellow.style.opacity, lightning.style.opacity]).toEqual(["1", "1", "1", "1"]);
  expect(yellow.style.filter).toBe("brightness(1)");
  expect(apply(3880)).toBe(0.5);
  expect(apply(3940)).toBe(1);
  expect(apply(4040)).toBe(1);
  expect(apply(4470)).toBe(0.5);
  expect(apply(4900)).toBe(0);
});
