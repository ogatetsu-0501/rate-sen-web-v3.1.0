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

  it("旧版の初期値と、切替先で明示された設定を区別する", async () => {
    const old = bundle("old", "旧形式");
    const modern = bundle("modern", "現行形式");
    Object.assign(modern.tournament, {
      "tournament-format": "tournament-only",
      "tournament-seed-player-ids": ["02", "01"],
      "preliminary-match-counts-by-league-size": { "size-2": 5 },
      "finals-third-place-match": false,
      "collect-bey-data": false,
      "grants-next-placement-rating-protection": true,
    });
    const options = {
      tournaments: [old, modern], mode: "all" as const, selectedTournamentId: undefined,
      canEditTournament: undefined, onOpen: vi.fn(), setError: vi.fn(), resetManagers: vi.fn(),
    };
    const { result } = renderHook(() => useTournamentEditDraft(options));
    await waitFor(() => expect(result.current.editTournamentId).toBe("old"));
    expect(result.current.editTournamentFormat).toBe("league-and-tournament");
    expect(result.current.editMatchCountsByLeagueSize).toEqual({ "size-2": 1 });
    expect(result.current.editFinalsThirdPlaceMatch).toBe(true);
    expect(result.current.editCollectBeyData).toBe(true);
    expect(result.current.editGrantsNextPlacementRatingProtection).toBe(false);
    expect(result.current.editParticipantIds).not.toBe(old.tournament["participant-ids"]);
    expect(result.current.editGroupAssignments.A).not.toBe(old.tournament["preliminary-groups"].A);

    act(() => { result.current.selectEditTournament("modern"); });
    expect(result.current.editTournamentId).toBe("modern");
    expect(result.current.editTournamentFormat).toBe("tournament-only");
    expect(result.current.editTournamentSeedPlayerIds).toEqual(["02", "01"]);
    expect(result.current.editTournamentSeedPlayerIds).not.toBe(modern.tournament["tournament-seed-player-ids"]);
    expect(result.current.editMatchCountsByLeagueSize).toEqual({ "size-2": 5 });
    expect(result.current.editFinalsThirdPlaceMatch).toBe(false);
    expect(result.current.editCollectBeyData).toBe(false);
    expect(result.current.editGrantsNextPlacementRatingProtection).toBe(true);
  });

  it("別大会の一覧更新では入力を保持し、編集中の大会の原本が変われば読み直す", () => {
    const selected = bundle("selected", "公開済みの大会名");
    const other = bundle("other", "別大会");
    const options = {
      mode: "all" as const, selectedTournamentId: undefined,
      canEditTournament: undefined, onOpen: vi.fn(), setError: vi.fn(), resetManagers: vi.fn(),
    };
    const { result, rerender } = renderHook(
      ({ tournaments }: { tournaments: TournamentBundle[] }) => useTournamentEditDraft({ ...options, tournaments }),
      { initialProps: { tournaments: [selected, other] } },
    );
    expect(result.current.editTournamentId).toBe("selected");
    act(() => { result.current.setEditName("入力途中の名前"); });
    options.resetManagers.mockClear();

    rerender({ tournaments: [{ ...selected }, bundle("other", "別大会の更新")] });
    expect(result.current.editName).toBe("入力途中の名前");
    expect(options.resetManagers).not.toHaveBeenCalled();

    const refreshed = bundle("selected", "編集中の大会の新しい原本");
    rerender({ tournaments: [refreshed, other] });
    expect(result.current.editName).toBe("編集中の大会の新しい原本");
    expect(options.resetManagers).toHaveBeenCalledExactlyOnceWith(refreshed.tournament);
  });

  it("明示的に別大会を選ぶと、切替先のフォームを読み込む", () => {
    const first = bundle("first", "最初の大会");
    const next = bundle("next", "次の大会");
    const options = {
      tournaments: [first, next], mode: "all" as const, selectedTournamentId: undefined,
      canEditTournament: undefined, onOpen: vi.fn(), setError: vi.fn(), resetManagers: vi.fn(),
    };
    const { result } = renderHook(() => useTournamentEditDraft(options));
    act(() => { result.current.setEditName("入力途中の名前"); });
    act(() => { result.current.selectEditTournament("next"); });
    expect(result.current.editTournamentId).toBe("next");
    expect(result.current.editName).toBe("次の大会");
  });

  it("統合画面の編集対象が閲覧専用になれば閉じ、再び選べるときは原本から開く", () => {
    const editable = bundle("editable", "保存された大会名");
    const other = bundle("other", "別大会");
    const options = {
      tournaments: [editable, other], mode: "edit" as const, selectedTournamentId: "editable",
      onOpen: vi.fn(), setError: vi.fn(), resetManagers: vi.fn(),
    };
    const { result, rerender } = renderHook(
      ({ canEdit }: { canEdit: boolean }) => useTournamentEditDraft({
        ...options,
        canEditTournament: tournament => tournament["tournament-id"] === "other" || canEdit,
      }),
      { initialProps: { canEdit: true } },
    );
    expect(result.current.editBundle).toBe(editable);
    act(() => { result.current.setEditName("今回だけの入力"); });
    // 権限・原本ともに同じ場合は、判定関数が再生成されても入力を保持。
    rerender({ canEdit: true });
    expect(result.current.editName).toBe("今回だけの入力");

    options.resetManagers.mockClear();
    rerender({ canEdit: false });
    expect(result.current.editBundle).toBeNull();
    expect(options.resetManagers).not.toHaveBeenCalled();
    expect(options.onOpen).not.toHaveBeenCalled();

    rerender({ canEdit: true });
    expect(result.current.editBundle).toBe(editable);
    expect(result.current.editName).toBe("保存された大会名");
    expect(options.resetManagers).toHaveBeenCalledExactlyOnceWith(editable.tournament);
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
