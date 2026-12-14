import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { automaticTournamentPlan } from "@core/tournament-plan";
import { defaultMatchCountsByLeagueSize } from "../tournamentFormModel";
import { useTournamentCreateDraft } from "../useTournamentCreateDraft";

describe("新規大会の下書き", () => {
  it("トーナメントのみの場合は参加者を選んでも予選設定を作らない", () => {
    const setError = vi.fn();
    const { result } = renderHook(() => useTournamentCreateDraft({ ratingStates: {}, tournaments: [], setError }));
    act(() => { result.current.formDraft.changeTournamentFormat("tournament-only"); });
    act(() => { result.current.formDraft.toggleParticipant("01"); });
    expect(result.current.formDraft.participantIds).toEqual(["01"]);
    expect(result.current.formDraft.tournamentFormat).toBe("tournament-only");
    expect(result.current.formDraft.hasPreliminary).toBe(false);
    expect(result.current.formDraft.groupAssignments).toEqual({});
    expect(result.current.formDraft.matchCount).toBe(0);
  });

  it("2〜24名のリーグ別試合数と保存用の既定試合数が同じ計画を参照する", () => {
    const setError = vi.fn();
    const { result } = renderHook(() => useTournamentCreateDraft({ ratingStates: {}, tournaments: [], setError }));
    for (let count = 1; count <= 24; count += 1) {
      act(() => { result.current.formDraft.toggleParticipant(String(count)); });
      if (count < 2) continue;
      const plan = automaticTournamentPlan(count);
      expect(result.current.formDraft.participantCount).toBe(count);
      expect(result.current.formDraft.leagueCount).toBe(plan["league-count"]);
      const expected = plan["tournament-format"] === "league-only"
        ? defaultMatchCountsByLeagueSize(count, 1)
        : plan["match-counts-by-league-size"];
      expect(result.current.formDraft.matchCountsByLeagueSize).toEqual(expected);
      expect(result.current.formDraft.matchCount).toBe(Object.values(expected).at(0) ?? 0);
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
    act(() => { result.current.formDraft.changeTournamentFormat(format); });
    expect(result.current.formDraft.participantSelectionLimit).toBe(limit);
    for (let id = 1; id <= limit + 1; id++) {
      act(() => { result.current.formDraft.toggleParticipant(String(id)); });
    }
    expect(result.current.formDraft.participantCount).toBe(limit);
    expect(result.current.formDraft.participantIds).not.toContain(String(limit + 1));
    act(() => { result.current.formDraft.toggleParticipant("1"); });
    expect(result.current.formDraft.participantCount).toBe(limit - 1);
    expect(result.current.formDraft.participantIds).not.toContain("1");
  });

  it("作成後のリセットは日付を保ち、設定と参加者を既定値へ戻す", () => {
    const setError = vi.fn();
    const { result } = renderHook(() => useTournamentCreateDraft({ ratingStates: {}, tournaments: [], setError }));
    act(() => {
      result.current.formDraft.setHeldOn("2026-12-15");
      result.current.formDraft.setName("練習会");
      result.current.formDraft.setCollectBeyData(false);
      result.current.formDraft.changeTournamentFormat("tournament-only");
    });
    act(() => { result.current.formDraft.toggleParticipant("01"); });
    act(() => { result.current.resetCreateDraft(); });
    expect(result.current.formDraft.heldOn).toBe("2026-12-15");
    expect(result.current.formDraft.name).toBe("");
    expect(result.current.formDraft.participantIds).toEqual([]);
    expect(result.current.formDraft.tournamentFormat).toBe("league-and-tournament");
    expect(result.current.formDraft.collectBeyData).toBe(true);
  });
});

it("決勝方式の変更は進出数と作成済み空欄表をまとめて破棄し、参加者は維持する", () => {
  const setError = vi.fn();
  const { result } = renderHook(() => useTournamentCreateDraft({ ratingStates: {}, tournaments: [], setError }));
  const ids = Array.from({ length: 12 }, (_, i) => String(i + 1));
  for (const id of ids) act(() => { result.current.formDraft.toggleParticipant(id); });
  act(() => { result.current.createBlankLeagueSheets(); });
  expect(result.current.blankLeagueTemplates.length).toBeGreaterThan(0);
  act(() => { result.current.formDraft.setFinalsCounts({ A: 1, B: 2 }); });
  expect(result.current.formDraft.finalsCounts).toEqual({ A: 1, B: 2 });

  act(() => { result.current.formDraft.changeFinalsMode("balanced"); });
  expect(result.current.formDraft.finalsMode).toBe("balanced");
  expect(result.current.formDraft.finalsCounts).toEqual({});
  expect(result.current.blankLeagueTemplates).toEqual([]);
  expect(result.current.formDraft.participantIds).toEqual(ids);
  expect(result.current.formDraft).not.toHaveProperty("resetCreateDraft");
  expect(result.current.formDraft).not.toHaveProperty("setBlankLeagueTemplates");
  expect(result.current.formDraft).not.toHaveProperty("printBlankLeagueSheets");
});
