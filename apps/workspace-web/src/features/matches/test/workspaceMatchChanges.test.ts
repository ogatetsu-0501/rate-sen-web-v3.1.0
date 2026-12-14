import { beforeEach, describe, expect, it, vi } from "vitest";
import { derivePlacements } from "@core/bracket";
import { FINAL_ROUNDS, PRELIMINARY_ROUND } from "@shared/constants";
import type { MatchRecord } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { ensureNextFinalMatch } from "@workspace/lib/finalsProgression";
import { applyWorkspaceMatchResult, finalizeWorkspacePreliminary, finalizeWorkspaceTournament } from "../workspaceMatchChanges";

vi.mock("@core/bracket", async (importOriginal) => ({
  ...await importOriginal<typeof import("@core/bracket")>(),
  derivePlacements: vi.fn(),
}));
vi.mock("@workspace/lib/finalsProgression", () => ({ ensureNextFinalMatch: vi.fn() }));

const match: MatchRecord = {
  "match-id": "m1", "player-1-management-id": "p1", "player-2-management-id": "p2",
  "player-1-score": null, "player-2-score": null, "round-name": PRELIMINARY_ROUND,
  "group-name": "A", "is-forfeit": false, "match-order": 1, status: "pending",
  "created-at": "", "updated-at": "",
};
const initial: TournamentBundle = {
  tournament: {
    "tournament-id": "example", "tournament-name": "大会", "held-on": "2026-12-08",
    "participant-ids": ["p1", "p2"], "preliminary-league-count": 1,
    "preliminary-match-count": 1, "finals-advance-mode": "standard", "preliminary-groups": { A: ["p1", "p2"] },
    "group-janken-orders": {}, "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": "",
    "placement-player-ids": [], "bey-entries": {}, "finalized-at": "", "created-at": "",
    "updated-at": "", "created-by-uid": "creator", revision: 1,
  },
  matches: [match],
};

describe("管理画面の対戦結果・大会確定", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(ensureNextFinalMatch).mockImplementation(bundle => bundle);
  });

  it("予選結果だけを更新し、不用意に決勝を進めない", () => {
    const editedMatch = { ...match, "player-1-score": 4, "player-2-score": 1 };
    const result = applyWorkspaceMatchResult(initial, editedMatch);
    expect(result.matches).toEqual([editedMatch]);
    expect(initial.matches[0]).toBe(match);
    expect(ensureNextFinalMatch).not.toHaveBeenCalled();
    expect(derivePlacements).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, "", false],
    [undefined, "confirmed", true],
    ["league-and-tournament", "", false],
    ["league-and-tournament", "confirmed", true],
    ["tournament-only", "", true],
    ["tournament-only", "confirmed", true],
  ] as const)("保存時の決勝進行: 方式 %s・予選確定 %s → %s", (format, preliminaryFinalizedAt, shouldAdvanceFinal) => {
    const existing = { ...initial, tournament: {
      ...initial.tournament, "tournament-format": format, "preliminary-finalized-at": preliminaryFinalizedAt,
    } };
    for (const round of [PRELIMINARY_ROUND, FINAL_ROUNDS[0]] as const) {
      vi.mocked(ensureNextFinalMatch).mockClear();
      const editedMatch: MatchRecord = {
        ...match, "round-name": round, "player-1-score": 4, "player-2-score": 1, status: "completed",
      };
      const result = applyWorkspaceMatchResult(existing, editedMatch);
      expect(result.matches).toEqual([editedMatch]);
      expect(result.tournament).toBe(existing.tournament);
      if (round !== PRELIMINARY_ROUND && shouldAdvanceFinal) {
        expect(ensureNextFinalMatch).toHaveBeenCalledExactlyOnceWith(result);
      } else {
        expect(ensureNextFinalMatch).not.toHaveBeenCalled();
      }
      expect(derivePlacements).not.toHaveBeenCalled();
    }
  });

  it("確定後の結果更新で順位を再評価し、未確定へ戻さない", () => {
    const existing = { ...initial, tournament: { ...initial.tournament, "finalized-at": "already-final" } };
    vi.mocked(derivePlacements).mockReturnValue(["p2", "p1"]);
    const result = applyWorkspaceMatchResult(existing, { ...match, "player-2-score": 4 });
    expect(result.tournament["placement-player-ids"]).toEqual(["p2", "p1"]);
    expect(result.tournament["finalized-at"]).toBe("already-final");
    expect(result.tournament.revision).toBe(2);
    expect(ensureNextFinalMatch).not.toHaveBeenCalled();
  });

  it("予選確定時に作成者を維持し、決勝カードの生成を呼ぶ", () => {
    const modified = { ...initial.tournament, "created-by-uid": "different" };
    const result = finalizeWorkspacePreliminary(initial, modified, initial.matches);
    expect(result.tournament["created-by-uid"]).toBe("creator");
    expect(ensureNextFinalMatch).toHaveBeenCalledWith(result);
  });

  it("必要な順位が揃わない場合に確定せず、揃ってから版を更新する", () => {
    vi.mocked(derivePlacements).mockReturnValueOnce(["p1"]).mockReturnValueOnce(["p1", "p2"]);
    expect(() => finalizeWorkspaceTournament(initial)).toThrow("決勝トーナメントの結果を確認");
    const result = finalizeWorkspaceTournament(initial);
    expect(result.tournament["finalized-at"]).not.toBe("");
    expect(result.tournament.revision).toBe(2);
    expect(result.matches).toBe(initial.matches);
  });
});
