import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { automaticTournamentPlan } from "@core/tournament-plan";
import { defaultMatchCountsByLeagueSize } from "../tournamentFormModel";
import { useTournamentCreateDraft } from "../useTournamentCreateDraft";

describe("新規大会の下書き", () => {
  it("トーナメントのみの場合は参加者を選んでも予選設定を作らない", () => {
    const setError = vi.fn();
    const { result } = renderHook(() => useTournamentCreateDraft({ ratingStates: {}, tournaments: [], setError }));
    act(() => { result.current.changeTournamentFormat("tournament-only"); });
    act(() => { result.current.toggleParticipant("01"); });
    expect(result.current.participantIds).toEqual(["01"]);
    expect(result.current.tournamentFormat).toBe("tournament-only");
    expect(result.current.hasPreliminary).toBe(false);
    expect(result.current.groupAssignments).toEqual({});
    expect(result.current.matchCount).toBe(0);
  });

  it("2〜24名のリーグ別試合数と保存用の既定試合数が同じ計画を参照する", () => {
    const setError = vi.fn();
    const { result } = renderHook(() => useTournamentCreateDraft({ ratingStates: {}, tournaments: [], setError }));
    for (let count = 1; count <= 24; count += 1) {
      act(() => { result.current.toggleParticipant(String(count)); });
      if (count < 2) continue;
      const plan = automaticTournamentPlan(count);
      expect(result.current.participantCount).toBe(count);
      expect(result.current.leagueCount).toBe(plan["league-count"]);
      const expected = plan["tournament-format"] === "league-only"
        ? defaultMatchCountsByLeagueSize(count, 1)
        : plan["match-counts-by-league-size"];
      expect(result.current.matchCountsByLeagueSize).toEqual(expected);
      expect(result.current.matchCount).toBe(Object.values(expected).at(0) ?? 0);
    }
  });

  it.each([
    ["league-and-tournament", 24],
    ["league-only", 24],
    ["tournament-only", 32],
  ] as const)("%sの参加枠%dを超えて追加できず、上限からの解除はできる", (format, limit) => {
    const { result } = renderHook(() => useTournamentCreateDraft({
      ratingStates: {}, tournaments: [], setError: vi.fn(),
    }));
    act(() => { result.current.changeTournamentFormat(format); });
    expect(result.current.participantSelectionLimit).toBe(limit);
    for (let id = 1; id <= limit + 1; id++) {
      act(() => { result.current.toggleParticipant(String(id)); });
    }
    expect(result.current.participantCount).toBe(limit);
    expect(result.current.participantIds).not.toContain(String(limit + 1));
    act(() => { result.current.toggleParticipant("1"); });
    expect(result.current.participantCount).toBe(limit - 1);
    expect(result.current.participantIds).not.toContain("1");
  });

  it("作成後のリセットは日付を保ち、設定と参加者を既定値へ戻す", () => {
    const setError = vi.fn();
    const { result } = renderHook(() => useTournamentCreateDraft({ ratingStates: {}, tournaments: [], setError }));
    act(() => {
      result.current.setHeldOn("2026-12-15");
      result.current.setName("練習会");
      result.current.setCollectBeyData(false);
      result.current.changeTournamentFormat("tournament-only");
    });
    act(() => { result.current.toggleParticipant("01"); });
    act(() => { result.current.resetCreateDraft(); });
    expect(result.current.heldOn).toBe("2026-12-15");
    expect(result.current.name).toBe("");
    expect(result.current.participantIds).toEqual([]);
    expect(result.current.tournamentFormat).toBe("league-and-tournament");
    expect(result.current.collectBeyData).toBe(true);
  });
});
