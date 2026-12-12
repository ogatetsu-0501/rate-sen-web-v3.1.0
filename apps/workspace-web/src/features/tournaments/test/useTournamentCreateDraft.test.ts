import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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
