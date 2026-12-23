import { afterEach, expect, it, vi } from "vitest";
import { printExportSheet } from "../exportPrint";

afterEach(() => vi.restoreAllMocks());

it.each([
  ["league", "print-league-sheets"],
  ["bracket", "print-tournament-bracket"],
  ["roster", "print-participant-roster"],
] as const)("印刷 %s の間だけ対応するレイアウトを適用し、失敗でも後片付けをする", (kind, className) => {
  const spy = vi.spyOn(window, "print").mockImplementation(() => {
    expect(document.body).toHaveClass(className);
    const style = document.getElementById("participant-roster-page-style");
    if (kind === "roster") {
      expect(style).toHaveTextContent("@page { size: A4 portrait; margin: 6mm; }");
    } else {
      expect(style).toBeNull();
    }
    throw new Error("synthetic print failure");
  });
  expect(() => printExportSheet(kind)).toThrow("synthetic print failure");
  expect(document.body).not.toHaveClass(className);
  expect(document.getElementById("participant-roster-page-style")).toBeNull();
  expect(spy).toHaveBeenCalledTimes(1);
});
