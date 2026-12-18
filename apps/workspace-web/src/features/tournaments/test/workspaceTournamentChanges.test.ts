import { describe, expect, it, vi } from "vitest";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import {
  assertTournamentManagerSelection, buildOwnedTournamentDraft, buildTournamentBeyEdit, buildTournamentManagersEdit,
} from "../workspaceTournamentChanges";

const existing: TournamentBundle = {
  tournament: {
    "tournament-id": "example", "tournament-name": "テスト", "held-on": "2026-12-08",
    "participant-ids": ["p1", "p2"], "preliminary-league-count": 1, "preliminary-match-count": 1,
    "preliminary-groups": { A: ["p1", "p2"] }, "group-janken-orders": {}, "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": "", "placement-player-ids": [],
    "finals-advance-mode": "standard", "bey-entries": {}, "finalized-at": "",
    "created-by-uid": "creator", "owner-uid": "owner", "manager-uids": ["helper"],
    "created-at": "", "updated-at": "", revision: 4,
  },
  matches: [],
};

describe("管理画面の大会変更モデル", () => {
  it("新規大会の作成者と主担当はログイン管理者になる", () => {
    const result = buildOwnedTournamentDraft(existing, "operator");
    expect(result.tournament).toMatchObject({
      "created-by-uid": "operator", "owner-uid": "operator", "manager-uids": [],
    });
    expect(existing.tournament["created-by-uid"]).toBe("creator");
  });

  it("重複・無効な担当を拒否し、担当変更は作成者や試合に影響しない", () => {
    const invalid = { "tournament-id": "example", "owner-uid": "next", "manager-uids": ["next"] };
    expect(() => assertTournamentManagerSelection(invalid)).toThrow("重複または不正");
    const input = { ...invalid, "manager-uids": ["assist"] };
    const clock = vi.fn(() => "now");
    expect(() => buildTournamentManagersEdit(existing, input, new Set(["next"]), clock)).toThrow("有効な管理者");
    expect(clock).not.toHaveBeenCalled();
    const result = buildTournamentManagersEdit(existing, input, new Set(["next", "assist"]), clock);
    expect(result.tournament).toMatchObject({
      "created-by-uid": "creator", "owner-uid": "next", "manager-uids": ["assist"], "updated-at": "now", revision: 5,
    });
    expect(result.matches).toBe(existing.matches);
  });

  it("採用ベイの編集で作成者と対戦を維持する", () => {
    const change = { ...existing.tournament, "created-by-uid": "different", "bey-entries": { p1: [{ parts: ["sample"] }] } };
    const result = buildTournamentBeyEdit(existing, change, "now");
    expect(result.tournament["created-by-uid"]).toBe("creator");
    expect(result.tournament["bey-entries"]).toEqual(change["bey-entries"]);
    expect(result.matches).toBe(existing.matches);
  });
});
