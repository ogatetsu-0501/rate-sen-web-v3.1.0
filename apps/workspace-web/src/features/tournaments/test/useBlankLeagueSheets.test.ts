import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useBlankLeagueSheets } from "../useBlankLeagueSheets";

const fixture = {
  hasPreliminary: true,
  participantCount: 4,
  hasValidMatchCounts: true,
  leagueCount: 1 as const,
  matchCount: 3,
  matchCountsByLeagueSize: { "4": 3 },
  finalsMode: "standard" as const,
};

describe("空欄リーグ表の準備", () => {
  it("有効なら表を作り、予選なしに変わった場合は表を消す", () => {
    const setError = vi.fn();
    const { result, rerender } = renderHook(
      ({ hasPreliminary }) => useBlankLeagueSheets({ ...fixture, hasPreliminary, setError }),
      { initialProps: { hasPreliminary: true } },
    );
    act(() => { result.current.createBlankLeagueSheets(); });
    expect(result.current.blankLeagueTemplates).toHaveLength(1);
    expect(setError).toHaveBeenLastCalledWith("");
    rerender({ hasPreliminary: false });
    act(() => { result.current.createBlankLeagueSheets(); });
    expect(result.current.blankLeagueTemplates).toEqual([]);
  });

  it("不正な予選試合数は画面のエラーに渡す", () => {
    const setError = vi.fn();
    const { result } = renderHook(() => useBlankLeagueSheets({ ...fixture, hasValidMatchCounts: false, setError }));
    act(() => { result.current.createBlankLeagueSheets(); });
    expect(result.current.blankLeagueTemplates).toEqual([]);
    expect(setError).toHaveBeenCalledWith("リーグ人数ごとの予選試合数を確認してください。");
  });

  it("印刷に失敗しても、印刷専用クラスを外す", () => {
    const { result } = renderHook(() => useBlankLeagueSheets({ ...fixture, setError: vi.fn() }));
    const mock = vi.spyOn(window, "print").mockImplementation(() => {
      expect(document.body).toHaveClass("print-blank-league-template");
      throw new Error("fixture print unavailable");
    });
    try {
      expect(() => result.current.printBlankLeagueSheets()).toThrow("fixture print unavailable");
      expect(document.body).not.toHaveClass("print-blank-league-template");
    } finally {
      mock.mockRestore();
    }
  });
});
