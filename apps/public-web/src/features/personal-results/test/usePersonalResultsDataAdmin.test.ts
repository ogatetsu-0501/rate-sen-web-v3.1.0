import { deferred } from "@shared/test/fixtures/deferred";
import { player } from "@public/test/fixtures/adminPlayer";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayerRecord, PublicTournamentIndexEntry } from "@shared/types";
import type { LoadedPersonalData } from "../types";

const mocks = vi.hoisted(() => ({
  loadPersonalAccount: vi.fn(),
  loadLinkedPlayers: vi.fn(),
  loadAllPlayersForAdmin: vi.fn(),
  loadPublicWorkspaceRole: vi.fn(),
  loadPrivateDataKeys: vi.fn(),
  loadPersonalTournamentData: vi.fn(),
}));

vi.mock("@public/lib/firebase", () => ({
  loadPersonalAccount: mocks.loadPersonalAccount,
  loadLinkedPlayers: mocks.loadLinkedPlayers,
  loadAllPlayersForAdmin: mocks.loadAllPlayersForAdmin,
  loadPublicWorkspaceRole: mocks.loadPublicWorkspaceRole,
  loadPrivateDataKeys: mocks.loadPrivateDataKeys,
}));

vi.mock("../personalDataLoader", () => ({
  loadPersonalTournamentData: mocks.loadPersonalTournamentData,
}));

import { usePersonalResultsData } from "../usePersonalResultsData";

const user = { uid: "viewer-uid" } as User;
const tournament: PublicTournamentIndexEntry = {
  "tournament-id": "participated",
  "tournament-name": "合成大会",
  "held-on": "2026-11-11",
  month: "2026-11",
  "participant-ids": ["001", "002"],
  "top-four": [],
};
const tournaments = [tournament];
const otherTournament = { ...tournament, "tournament-id": "other", "participant-ids": ["003"] };


describe("usePersonalResultsData player scope", () => {
  it.each(["revision", "account", "tournaments"] as const)(
    "戦績取得後に %s が変わると、最初の再描画から旧戦績と旧役割を隠す",
    async (change) => {
      const nextAccount = deferred<PlayerRecord[]>();
      mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
      mocks.loadAllPlayersForAdmin.mockResolvedValueOnce([player("001", "以前の選手")]).mockReturnValueOnce(nextAccount.promise);
      const initialized = { viewer: user, index: tournaments, revision: 7 };
      const seen: { isLoading: boolean; isAdmin: boolean; players: string[]; loaded: string | null }[] = [];
      const { result, rerender } = renderHook(({ viewer, index, revision }) => {
        const state = usePersonalResultsData(viewer, index, revision);
        seen.push({ isLoading: state.isLoading, isAdmin: !!state.role, players: state.linkedPlayers.map(entry => entry["management-id"]), loaded: state.personalData?.playerId ?? null });
        return state;
      }, { initialProps: initialized });
      await waitFor(() => expect(result.current.personalData?.playerId).toBe("001"));

      seen.length = 0;
      rerender({
        viewer: change === "account" ? { ...user, uid: "next-user" } : user,
        index: change === "tournaments" ? [...tournaments] : tournaments,
        revision: change === "revision" ? 8 : 7,
      });
      expect(seen[0]).toEqual({ isLoading: true, isAdmin: false, players: [], loaded: null });
      expect(mocks.loadPersonalTournamentData).toHaveBeenCalledOnce();
      await act(async () => { nextAccount.resolve([player("002", "新しい選手")]); });
      await waitFor(() => expect(result.current.personalData?.playerId).toBe("002"));
      expect(result.current.linkedPlayers.map(entry => entry["management-id"])).toEqual(["002"]);
    },
  );

  it("選手を切り替えた最初の再描画から以前の戦績を表示しない", async () => {
    const seen: { selected: string; loaded: string | null; isLoading: boolean }[] = [];
    mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
    mocks.loadAllPlayersForAdmin.mockResolvedValue([player("001", "A"), player("002", "B")]);
    const { result } = renderHook(() => {
      const state = usePersonalResultsData(user, tournaments);
      seen.push({ selected: state.selectedPlayerId, loaded: state.personalData?.playerId ?? null, isLoading: state.isLoading });
      return state;
    });
    await waitFor(() => expect(result.current.personalData?.playerId).toBe("001"));

    seen.length = 0;
    act(() => result.current.setSelectedPlayerId("002"));
    expect(seen[0]).toEqual({ selected: "002", loaded: null, isLoading: true });
    await waitFor(() => expect(result.current.personalData?.playerId).toBe("002"));
  });

  it("失敗理由が空のときは戦績の取得エラーを表示する", async () => {
    mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
    mocks.loadAllPlayersForAdmin.mockResolvedValue([player("001", "A")]);
    mocks.loadPersonalTournamentData.mockRejectedValueOnce(new Error(""));
    const { result } = renderHook(() => usePersonalResultsData(user, tournaments));
    await waitFor(() => expect(result.current.loadError).toBe("戦績を読み込めませんでした。"));
    expect(result.current.isLoading).toBe(false);
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadPrivateDataKeys.mockResolvedValue({
      "active-key-id": "private-v1",
      keys: { "private-v1": "test-key" },
    });
    mocks.loadPersonalTournamentData.mockImplementation(async (_tournaments, playerId: string) => ({
      playerId,
      tournaments: [],
    }));
  });

  it.each([
    { role: "admin", message: "本人に紐づく選手、または担当大会の参加選手がまだ登録されていません。" },
    { role: "super-admin", message: "管理対象のプレイヤーが登録されていません。" },
    { role: null, message: "このアカウントに表示できるブレーダーが登録されていません。" },
  ])("選手がいない場合はロール $role の案内を表示する", async ({ role, message }) => {
    mocks.loadPublicWorkspaceRole.mockResolvedValue(role);
    mocks.loadAllPlayersForAdmin.mockResolvedValue([]);
    mocks.loadPersonalAccount.mockResolvedValue(null);
    mocks.loadLinkedPlayers.mockResolvedValue([]);

    const { result } = renderHook(() => usePersonalResultsData(user, tournaments));

    await waitFor(() => expect(result.current.loadError).toBe(message));
    expect(result.current.linkedPlayers).toEqual([]);
    expect(result.current.isLoading).toBe(false);
    expect(mocks.loadPersonalTournamentData).not.toHaveBeenCalled();
  });

  it.each([
    { name: "公開大会なし", index: [] },
    { name: "他の選手の大会のみ", index: [otherTournament] },
  ])("$name なら、鍵が未準備でも空の戦績を表示する", async ({ index }) => {
    mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
    mocks.loadAllPlayersForAdmin.mockResolvedValue([player("001", "A")]);
    mocks.loadPrivateDataKeys.mockRejectedValue(new Error("復号鍵は未準備"));
    const { result } = renderHook(() => usePersonalResultsData(user, index));

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.personalData).toEqual({ playerId: "001", tournaments: [] });
    expect(result.current.loadError).toBe("");
    expect(mocks.loadPrivateDataKeys).not.toHaveBeenCalled();
    expect(mocks.loadPersonalTournamentData).not.toHaveBeenCalled();
  });

  it("参加大会だけを取得し、不参加の選手へ切り替えたら鍵を取り直さない", async () => {
    mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
    mocks.loadAllPlayersForAdmin.mockResolvedValue([player("001", "A"), player("004", "B")]);
    const index = [otherTournament, ...tournaments];
    const { result } = renderHook(() => usePersonalResultsData(user, index));

    await waitFor(() => expect(result.current.personalData?.playerId).toBe("001"));
    expect(mocks.loadPersonalTournamentData.mock.calls[0][0]).toEqual(tournaments);
    expect(mocks.loadPrivateDataKeys).toHaveBeenCalledOnce();
    act(() => result.current.setSelectedPlayerId("004"));
    await waitFor(() => expect(result.current.personalData).toEqual({ playerId: "004", tournaments: [] }));
    expect(mocks.loadPrivateDataKeys).toHaveBeenCalledOnce();
    expect(mocks.loadPersonalTournamentData).toHaveBeenCalledOnce();
  });

  it("管理者は全プレイヤーを選択して個人戦績を閲覧できる", async () => {
    const players = [player("001", "A"), player("002", "B")];
    mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
    mocks.loadAllPlayersForAdmin.mockResolvedValue(players);

    const { result } = renderHook(() => usePersonalResultsData(user, tournaments));

    await waitFor(() => expect(result.current.linkedPlayers).toHaveLength(2));
    expect(result.current.role).toBe("super-admin");
    expect(result.current.selectedPlayerId).toBe("001");
    expect(mocks.loadPersonalAccount).not.toHaveBeenCalled();
    expect(mocks.loadLinkedPlayers).not.toHaveBeenCalled();

    act(() => result.current.setSelectedPlayerId("002"));
    await waitFor(() => expect(result.current.personalData?.playerId).toBe("002"));
  });

  it.each(["switch", "sign-out"] as const)(
    "鍵の取得中に %s が起きた場合は、古い選手の戦績を読み込まない",
    async (action) => {
      const keys = { "active-key-id": "private-v1", keys: { "private-v1": "test-key" } };
      const previous = deferred<typeof keys>();
      mocks.loadPrivateDataKeys.mockReturnValueOnce(previous.promise);
      mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
      mocks.loadAllPlayersForAdmin.mockResolvedValue([player("001", "A"), player("002", "B")]);
      const requestedPlayerIds = () => mocks.loadPersonalTournamentData.mock.calls.map(([, id]) => id);
      const initialProps: { viewer: User | null } = { viewer: user };
      const { result, rerender } = renderHook(
        ({ viewer }) => usePersonalResultsData(viewer, tournaments),
        { initialProps },
      );

      await waitFor(() => expect(mocks.loadPrivateDataKeys).toHaveBeenCalledOnce());
      expect(result.current.selectedPlayerId).toBe("001");
      expect(requestedPlayerIds()).toEqual([]);
      expect(result.current.isLoading).toBe(true);

      if (action === "switch") {
        act(() => result.current.setSelectedPlayerId("002"));
        await waitFor(() => expect(result.current.personalData?.playerId).toBe("002"));
        expect(mocks.loadPersonalTournamentData).toHaveBeenCalledWith(tournaments, "002", keys);
      } else {
        rerender({ viewer: null });
        expect(result.current.selectedPlayerId).toBe("");
        expect(result.current.personalData).toBeNull();
      }

      await act(async () => { previous.resolve(keys); });
      expect(requestedPlayerIds()).toEqual(action === "switch" ? ["002"] : []);
      expect(result.current.personalData?.playerId ?? null).toBe(action === "switch" ? "002" : null);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.loadError).toBe("");
    },
  );

  it("選択を切り替えた後は、前の選手の遅い成功で戦績を上書きしない", async () => {
    const previous = deferred<LoadedPersonalData>();
    const current = deferred<LoadedPersonalData>();
    mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
    mocks.loadAllPlayersForAdmin.mockResolvedValue([player("001", "A"), player("002", "B")]);
    mocks.loadPersonalTournamentData.mockImplementation((_index, playerId: string) =>
      playerId === "001" ? previous.promise : current.promise);

    const { result } = renderHook(() => usePersonalResultsData(user, tournaments));
    await waitFor(() => expect(mocks.loadPersonalTournamentData.mock.calls.map(([, id]) => id)).toEqual(["001"]));
    act(() => result.current.setSelectedPlayerId("002"));
    await waitFor(() => expect(mocks.loadPersonalTournamentData.mock.calls.map(([, id]) => id)).toEqual(["001", "002"]));
    await act(async () => { current.resolve({ playerId: "002", tournaments: [] }); });
    expect(result.current.personalData?.playerId).toBe("002");
    expect(result.current.isLoading).toBe(false);

    await act(async () => { previous.resolve({ playerId: "001", tournaments: [] }); });
    expect(result.current.selectedPlayerId).toBe("002");
    expect(result.current.personalData?.playerId).toBe("002");
    expect(result.current.isLoading).toBe(false);
    expect(result.current.loadError).toBe("");
  });

  it("前の選手の通信失敗は、新しい選手の読み込みを終わらせない", async () => {
    const previous = deferred<LoadedPersonalData>();
    const current = deferred<LoadedPersonalData>();
    mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
    mocks.loadAllPlayersForAdmin.mockResolvedValue([player("001", "A"), player("002", "B")]);
    mocks.loadPersonalTournamentData.mockImplementation((_index, playerId: string) =>
      playerId === "001" ? previous.promise : current.promise);

    const { result } = renderHook(() => usePersonalResultsData(user, tournaments));
    await waitFor(() => expect(mocks.loadPersonalTournamentData.mock.calls.map(([, id]) => id)).toEqual(["001"]));
    act(() => result.current.setSelectedPlayerId("002"));
    await waitFor(() => expect(mocks.loadPersonalTournamentData.mock.calls.map(([, id]) => id)).toEqual(["001", "002"]));
    await act(async () => { previous.reject(new Error("前の選手の合成通信エラー")); });
    expect(result.current.isLoading).toBe(true);
    expect(result.current.loadError).toBe("");
    expect(result.current.personalData).toBeNull();

    await act(async () => { current.resolve({ playerId: "002", tournaments: [] }); });
    expect(result.current.personalData?.playerId).toBe("002");
    expect(result.current.isLoading).toBe(false);
    expect(result.current.loadError).toBe("");
  });

  it("公開版が切り替わった後の通信失敗は、古い読込状態を残さずに表示する", async () => {
    const players = [player("001", "合成選手")];
    mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
    mocks.loadAllPlayersForAdmin.mockResolvedValueOnce(players).mockRejectedValueOnce(new Error("合成通信エラー"));
    let finishPrevious!: (value: { playerId: string; tournaments: [] }) => void;
    mocks.loadPersonalTournamentData.mockReturnValue(new Promise(resolve => { finishPrevious = resolve; }));
    const { result, rerender } = renderHook(({ revision }) => usePersonalResultsData(user, tournaments, revision), {
      initialProps: { revision: 7 },
    });
    await waitFor(() => expect(mocks.loadPersonalTournamentData).toHaveBeenCalledOnce());
    expect(result.current.isLoading).toBe(true);

    rerender({ revision: 8 });
    await waitFor(() => expect(result.current.loadError).toBe("合成通信エラー"));
    expect(result.current.isLoading).toBe(false);
    await act(async () => { finishPrevious({ playerId: "001", tournaments: [] }); });
    expect(result.current.personalData).toBeNull();
    expect(result.current.loadError).toBe("合成通信エラー");
  });

  it("通常ユーザーは同じログインID/UIDに紐づく複数プレイヤーを切り替えられる", async () => {
    const players = [
      player("001", "A", "viewer-uid"),
      player("002", "B", "viewer-uid"),
    ];
    mocks.loadPublicWorkspaceRole.mockResolvedValue(null);
    mocks.loadPersonalAccount.mockResolvedValue({
      "player-id": "001",
      enabled: true,
      "updated-at": "2026-10-15T00:00:00.000Z",
    });
    mocks.loadLinkedPlayers.mockResolvedValue(players);

    const { result } = renderHook(() => usePersonalResultsData(user, tournaments));

    await waitFor(() => expect(result.current.linkedPlayers).toHaveLength(2));
    expect(result.current.role).toBeNull();
    expect(result.current.selectedPlayerId).toBe("001");

    act(() => result.current.setSelectedPlayerId("002"));
    await waitFor(() => expect(result.current.personalData?.playerId).toBe("002"));
  });
  it("通常管理者は本人と担当大会の参加者の過去戦績だけを表示する", async () => {
    const players = [player("001", "A"), player("002", "B"), player("003", "C"), player("004", "本人", "viewer-uid")];
    const index: PublicTournamentIndexEntry[] = [{
      "tournament-id": "own-tournament",
      "tournament-name": "自分の大会",
      "created-by-uid": "another-admin",
      "owner-uid": "another-admin",
      "manager-uids": ["viewer-uid"],
      "held-on": "2026-11-11",
      month: "2026-11",
      "participant-ids": ["001", "002"],
      "top-four": [],
    }, {
      "tournament-id": "other-tournament",
      "tournament-name": "別管理者の大会",
      "created-by-uid": "someone-else",
      "held-on": "2026-11-11",
      month: "2026-11",
      "participant-ids": ["001", "003"],
      "top-four": [],
    }, {
      "tournament-id": "own-history",
      "tournament-name": "本人の過去大会",
      "held-on": "2026-10-01",
      month: "2026-10",
      "participant-ids": ["004", "003"],
      "top-four": [],
    }, {
      "tournament-id": "outsider-only",
      "tournament-name": "対象外",
      "held-on": "2026-10-02",
      month: "2026-10",
      "participant-ids": ["003"],
      "top-four": [],
    }];
    mocks.loadPersonalAccount.mockResolvedValue({ enabled: true });
    mocks.loadPublicWorkspaceRole.mockResolvedValue("admin");
    mocks.loadAllPlayersForAdmin.mockResolvedValue(players);
    const { result } = renderHook(() => usePersonalResultsData(user, index));
    await waitFor(() => expect(result.current.linkedPlayers).toHaveLength(3));
    await waitFor(() => expect(mocks.loadPersonalTournamentData).toHaveBeenCalled());
    expect(result.current.selectedPlayerId).toBe("004");
    expect(mocks.loadPersonalTournamentData.mock.calls[0][0]).toEqual([index[2]]);
    act(() => result.current.setSelectedPlayerId("003"));
    expect(result.current.selectedPlayerId).toBe("004");
    act(() => result.current.setSelectedPlayerId("001"));
    await waitFor(() => expect(mocks.loadPersonalTournamentData).toHaveBeenLastCalledWith([index[0], index[1]], "001", expect.anything()));
    expect(result.current.role).toBe("admin");
  });

});
