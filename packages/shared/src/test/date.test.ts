import { describe, expect, it } from "vitest";
import { formatDateWithSlashes, formatHeldOn } from "../date";

describe("日付の表示", () => {
  it.each([
    ["2026-12-09", "2026/12/09"],
    ["2026-12", "2026/12"],
    ["", ""],
    ["—", "—"],
    ["2026/12/09", "2026/12/09"],
  ])("表示用に区切りだけを変える: %j", (input, expected) => {
    expect(formatDateWithSlashes(input)).toBe(expected);
  });

  it("従来の大会日付整形は変更しない", () => {
    expect(formatHeldOn("2026-12-09")).toBe("2026/12/09");
    expect(formatHeldOn("")).toBe("");
  });
});
