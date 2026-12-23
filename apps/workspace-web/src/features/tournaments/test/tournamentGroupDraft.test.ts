import { describe, expect, it, vi } from "vitest";
import {
  assignedTournamentPlayers, defaultTournamentLeagueDraft, drawTournamentGroups,
  hasCompleteTournamentAssignments, nextTournamentParticipants, setTournamentGroupSlot,
} from "../tournamentGroupDraft";

describe("大会の新規作成・修正で共通の参加枠", () => {
  it("上限に達していても解除でき、追加はできない", () => {
    const ids = ["p1", "p2"];
    expect(nextTournamentParticipants(ids, "p3", 2)).toBeUndefined();
    expect(nextTournamentParticipants(ids, "p1", 2)).toEqual(["p2"]);
    expect(nextTournamentParticipants(ids, "p3", 3)).toEqual(["p1", "p2", "p3"]);
    expect(ids).toEqual(["p1", "p2"]);
  });

  it("順番を問わず全員を一度ずつ配置し、未配置・重複・対象外を区別する", () => {
    const ids = ["p1", "p2", "p3"];
    expect(hasCompleteTournamentAssignments(ids, { B: ["p1", "p2"], A: ["p3"] })).toBe(true);
    expect(hasCompleteTournamentAssignments(ids, { A: ["p1", "p2", ""] })).toBe(false);
    expect(hasCompleteTournamentAssignments(ids, { A: ["p1", "p2"], C: ["p2"] })).toBe(false);
    expect(hasCompleteTournamentAssignments(ids, { A: ["p1", "p2", "other"] })).toBe(false);
  });

  it("所属枠だけを置き換え、空欄を参加済みとして扱わない", () => {
    const defaults = defaultTournamentLeagueDraft(8, 2);
    const groups = Object.keys(defaults.assignments) as (keyof typeof defaults.assignments)[];
    expect(groups).toHaveLength(2);
    expect(Object.values(defaults.assignments).map(slots => slots.length)).toEqual([4, 4]);
    const next = setTournamentGroupSlot(defaults.assignments, groups[0], 1, "p1");
    expect(assignedTournamentPlayers(next)).toEqual(["p1"]);
    expect(assignedTournamentPlayers(defaults.assignments)).toEqual([]);
    expect(next[groups[1]]).toBe(defaults.assignments[groups[1]]);
  });

  it("明示的な抽選で全参加者を一度ずつ配置する", () => {
    const ids = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"];
    const seed = vi.fn(() => "fixture-seed");
    const result = drawTournamentGroups({
      ids, ratingStates: {}, tournaments: [],
      target: { "tournament-id": "", "held-on": "2026-12-08", "created-at": "2026-12-08T00:00:00Z" },
      seed, leagueCount: 2,
    });
    expect(seed).toHaveBeenCalledOnce();
    expect(assignedTournamentPlayers(result).sort()).toEqual(ids);
  });
});
