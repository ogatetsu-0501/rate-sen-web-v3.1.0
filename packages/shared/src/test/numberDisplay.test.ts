import { describe, expect, it } from "vitest";
import { formatPercentValue, formatSignedPoints } from "../numberDisplay";

describe("数値の表示", () => {
  it.each([
    [null, "—"], [0, "0.0%"], [0.5, "0.5%"], [66.66, "66.7%"], [100, "100.0%"],
  ])("パーセント単位を換算せず表示する: %j", (input, expected) => {
    expect(formatPercentValue(input)).toBe(expected);
  });

  it.each([
    [null, "—"], [-2.34, "-2.3pt"], [0, "0.0pt"], [2.36, "+2.4pt"],
    [-0, "0.0pt"], [-0.01, "-0.0pt"], [0.01, "+0.0pt"],
  ])("ポイント差の符号と欠損を区別する: %j", (input, expected) => {
    expect(formatSignedPoints(input)).toBe(expected);
  });
});
