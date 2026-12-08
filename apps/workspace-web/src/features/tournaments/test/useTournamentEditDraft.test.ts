import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { useTournamentEditDraft } from "../useTournamentEditDraft";

function bundle(id: string, name: string): TournamentBundle {
  return {
    tournament: {
      "tournament-id": id, "tournament-name": name, "held-on": "2026-12-08",
      "participant-ids": ["01", "02"], "preliminary-league-count": 1, "preliminary-match-count": 1,
      "finals-advance-mode": "standard", "preliminary-groups": { A: ["01", "02"] },
      "group-janken-orders": {}, "confirmed-preliminary-rankings": {},
      "preliminary-finalized-at": "", "placement-player-ids": ["01"],
      "bey-entries": {}, "finalized-at": "", "created-at": "", "updated-at": "", revision: 1,
    },
    matches: [],
  };
}

describe("大会の編集下書き", () => {
  it("一覧では編集可能な大会だけを初期選択し、既存情報を読み込む", async () => {
    const editable = bundle("editable", "編集可");
    const options = {
      tournaments: [bundle("readonly", "閲覧専用"), editable],
      mode: "all" as const, selectedTournamentId: undefined,
      canEditTournament: (tournament: TournamentBundle["tournament"]) => tournament["tournament-id"] === "editable",
      onOpen: vi.fn(), setError: vi.fn(), resetManagers: vi.fn(),
    };
    const { result } = renderHook(() => useTournamentEditDraft(options));
    await waitFor(() => expect(result.current.editTournamentId).toBe("editable"));
    expect(result.current.editName).toBe("編集可");
    expect(result.current.editParticipantIds).toEqual(["01", "02"]);
    expect(result.current.editPlacements).toEqual(["01", "", "", ""]);
    act(() => { result.current.selectEditTournament("readonly"); });
    expect(options.setError).toHaveBeenCalledWith("この大会は閲覧専用です。");
    expect(result.current.editBundle).toBe(editable);
  });

  it("統合画面では指定大会がなければ別大会に切り替えない", () => {
    const options = {
      tournaments: [bundle("available", "別大会")], mode: "edit" as const, selectedTournamentId: "missing",
      canEditTournament: undefined, onOpen: vi.fn(), setError: vi.fn(), resetManagers: vi.fn(),
    };
    const { result } = renderHook(() => useTournamentEditDraft(options));
    expect(result.current.editBundle).toBeNull();
    expect(options.resetManagers).not.toHaveBeenCalled();
  });
});
