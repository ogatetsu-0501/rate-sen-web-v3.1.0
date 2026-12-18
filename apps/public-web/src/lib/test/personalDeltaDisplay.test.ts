import { expect, it } from "vitest";
import { personalDeltaClass } from "../personalDeltaDisplay";

it.each([
  [1.25, "personal-value--up"],
  [-1.25, "personal-value--down"],
  [0, ""],
  [-0, ""],
  [null, ""],
  [NaN, ""],
] as const)("差分 %s に従来の表示クラス %s を返す", (value, className) => {
  expect(personalDeltaClass(value)).toBe(className);
});
