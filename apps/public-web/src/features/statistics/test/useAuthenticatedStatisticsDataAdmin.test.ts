import { PrivateDataKeyNotReadyError } from "@public/lib/privateDataKeyError";
import { deferred } from "@shared/test/fixtures/deferred";
import { player } from "@public/test/fixtures/adminPlayer";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayerRecord, PublicTournamentIndexEntry } from "@shared/types";

const mocks = vi.hoisted(() => ({
  loadPersonalAccount: vi.fn(),
  loadLinkedPlayers: vi.fn(),
  loadAllPlayersForAdmin: vi.fn(),
  loadPublicWorkspaceRole: vi.fn(),
  loadPrivateDataKeys: vi.fn(),
  loadDecryptedTournamentData: vi.fn(),
}));

vi.mock("@public/lib/firebase", () => ({
  loadPersonalAccount: mocks.loadPersonalAccount,
  loadLinkedPlayers: mocks.loadLinkedPlayers,
  loadAllPlayersForAdmin: mocks.loadAllPlayersForAdmin,
  loadPublicWorkspaceRole: mocks.loadPublicWorkspaceRole,
  loadPrivateDataKeys: mocks.loadPrivateDataKeys,
}));

vi.mock("@public/lib/privateTournamentData", () => ({
  loadDecryptedTournamentData: mocks.loadDecryptedTournamentData,
}));

import { useAuthenticatedStatisticsData } from "../useAuthenticatedStatisticsData";
import { tournament } from "./fixtures/authenticatedStatistics";

const user = { uid: "viewer-uid" } as User;
const tournamentIndex: PublicTournamentIndexEntry[] = [];


describe("useAuthenticatedStatisticsData player scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadPrivateDataKeys.mockResolvedValue({
      "active-key-id": "private-v1",
      keys: { "private-v1": "test-key" },
    });
    mocks.loadDecryptedTournamentData.mockResolvedValue([]);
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

    const { result } = renderHook(() => useAuthenticatedStatisticsData(user, tournamentIndex));

    await waitFor(() => expect(result.current.loadError).toBe(message));
    expect(result.current.linkedPlayers).toEqual([]);
    expect(result.current.isLoading).toBe(false);
    expect(mocks.loadDecryptedTournamentData).not.toHaveBeenCalled();
    expect(mocks.loadPrivateDataKeys).not.toHaveBeenCalled();
  });

  it("大会がないときは復号鍵がなくても選手と空の統計を表示する", async () => {
    mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
    mocks.loadAllPlayersForAdmin.mockResolvedValue([player("001", "A")]);
    mocks.loadPrivateDataKeys.mockRejectedValue(new Error("復号鍵は未準備"));

    const { result } = renderHook(() => useAuthenticatedStatisticsData(user, tournamentIndex));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current).toMatchObject({ role: "super-admin", selectedPlayerId: "001", tournaments: [], loadError: "" });
    expect(mocks.loadPrivateDataKeys).not.toHaveBeenCalled();
    expect(mocks.loadDecryptedTournamentData).not.toHaveBeenCalled();
  });

  it("管理者は統計でも全プレイヤーを選択できる", async () => {
    const players = [player("001", "A"), player("002", "B")];
    mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
    mocks.loadAllPlayersForAdmin.mockResolvedValue(players);

    const { result } = renderHook(() => useAuthenticatedStatisticsData(user, tournamentIndex));

    await waitFor(() => expect(result.current.linkedPlayers).toHaveLength(2));
    expect(result.current.role).toBe("super-admin");
    expect(result.current.selectedPlayerId).toBe("001");
    expect(mocks.loadPersonalAccount).not.toHaveBeenCalled();
    expect(mocks.loadLinkedPlayers).not.toHaveBeenCalled();

    act(() => result.current.setSelectedPlayerId("002"));
    expect(result.current.selectedPlayerId).toBe("002");
  });

  it("通常ユーザーは同じログインID/UIDに紐づく複数プレイヤーを統計でも切り替えられる", async () => {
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

    const { result } = renderHook(() => useAuthenticatedStatisticsData(user, tournamentIndex));

    await waitFor(() => expect(result.current.linkedPlayers).toHaveLength(2));
    expect(result.current.role).toBeNull();
    expect(result.current.selectedPlayerId).toBe("001");

    act(() => result.current.setSelectedPlayerId("002"));
    expect(result.current.selectedPlayerId).toBe("002");
  });
  it("通常管理者は本人と担当大会の参加者の過去統計だけを選べる", async () => {
    const players = [player("001", "A"), player("002", "B"), player("003", "C"), player("004", "本人", "viewer-uid")];
    const index: PublicTournamentIndexEntry[] = [{
      "tournament-id": "own-tournament",
      "tournament-name": "自分の大会",
      "created-by-uid": "another-admin",
      "owner-uid": "viewer-uid",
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

    const { result } = renderHook(() => useAuthenticatedStatisticsData(user, index));
    await waitFor(() => expect(result.current.linkedPlayers).toHaveLength(3));
    expect(result.current.linkedPlayers.map((item) => item["management-id"])).toEqual(["004", "001", "002"]);
    expect(mocks.loadDecryptedTournamentData.mock.calls[0][0]).toEqual([index[0], index[1], index[2]]);
    expect(result.current.role).toBe("admin");
    expect(result.current.selectedPlayerId).toBe("004");
    act(() => result.current.setSelectedPlayerId("003"));
    expect(result.current.selectedPlayerId).toBe("004");
  });

  it.each(["success", "error"] as const)(
    "古い公開版の読み込みが %s で終わっても、新しい公開版の読み込みを上書きしない",
    async (outcome) => {
      const oldIndex = [{ ...tournament.index, "tournament-id": "old-tournament" }];
      const nextIndex = [{ ...tournament.index, "tournament-id": "next-tournament" }];
      const oldData = [{ ...tournament, index: oldIndex[0] }];
      const nextData = [{ ...tournament, index: nextIndex[0] }];
      const oldRequest = deferred<typeof oldData>();
      const nextRequest = deferred<typeof nextData>();
      mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
      mocks.loadAllPlayersForAdmin
        .mockResolvedValueOnce([player("001", "A")])
        .mockResolvedValueOnce([player("002", "B")]);
      mocks.loadDecryptedTournamentData
        .mockReturnValueOnce(oldRequest.promise)
        .mockReturnValueOnce(nextRequest.promise);

      const { result, rerender } = renderHook(
        ({ index, revision }) => useAuthenticatedStatisticsData(user, index, revision),
        { initialProps: { index: oldIndex, revision: 1 } },
      );
      await waitFor(() => expect(mocks.loadDecryptedTournamentData).toHaveBeenCalledTimes(1));
      rerender({ index: nextIndex, revision: 2 });
      await waitFor(() => expect(mocks.loadDecryptedTournamentData).toHaveBeenCalledTimes(2));
      expect(mocks.loadDecryptedTournamentData.mock.calls.map(([index]) => index)).toEqual([
        oldIndex,
        nextIndex,
      ]);

      await act(async () => {
        if (outcome === "success") oldRequest.resolve(oldData);
        else oldRequest.reject(new Error("古い公開版の読み込みに失敗"));
      });
      expect(result.current.isLoading).toBe(true);
      expect(result.current.loadError).toBe("");
      expect(result.current.linkedPlayers).toEqual([]);
      expect(result.current.tournaments).toEqual([]);

      await act(async () => nextRequest.resolve(nextData));
      expect(result.current.isLoading).toBe(false);
      expect(result.current.loadError).toBe("");
      expect(result.current.selectedPlayerId).toBe("002");
      expect(result.current.tournaments).toEqual(nextData);
    },
  );

  it.each([
    [new Error(), "ログインユーザー向け統計を読み込めませんでした。"],
    [new Error("synthetic Firebase internal detail"), "ログインユーザー向け統計を読み込めませんでした。"],
    [new PrivateDataKeyNotReadyError(), "非公開データ閲覧用の鍵がまだ準備されていません。"],
  ])("鍵取得失敗では内部理由を出さず、鍵未準備の案内は維持する (%s)", async (error, message) => {
    mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
    mocks.loadAllPlayersForAdmin.mockResolvedValue([player("001", "A")]);
    mocks.loadPrivateDataKeys.mockRejectedValueOnce(error);
    const index = [tournament.index];
    const { result } = renderHook(() => useAuthenticatedStatisticsData(user, index));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.loadError).toBe(message);
    expect(result.current.linkedPlayers).toEqual([]);
    expect(mocks.loadDecryptedTournamentData).not.toHaveBeenCalled();
  });

  it("管理者として取得済みでも新しい公開版の待機・失敗中は旧役割や選手を残さない", async () => {
    const oldIndex = [{ ...tournament.index, "tournament-id": "old" }];
    const nextIndex = [{ ...tournament.index, "tournament-id": "next" }];
    const newLoad = deferred<typeof oldIndex>();
    mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
    mocks.loadAllPlayersForAdmin.mockResolvedValue([player("001", "A")]);
    mocks.loadDecryptedTournamentData
      .mockResolvedValueOnce([tournament])
      .mockReturnValueOnce(newLoad.promise);
    const { result, rerender } = renderHook(
      ({ index, revision }) => useAuthenticatedStatisticsData(user, index, revision),
      { initialProps: { index: oldIndex, revision: 1 } },
    );
    await waitFor(() => expect(result.current.role).toBe("super-admin"));
    expect(result.current.linkedPlayers).toHaveLength(1);
    rerender({ index: nextIndex, revision: 2 });
    await waitFor(() => expect(mocks.loadDecryptedTournamentData).toHaveBeenCalledTimes(2));
    expect(result.current).toMatchObject({ role: null, isLoading: true, loadError: "", linkedPlayers: [], tournaments: [], selectedPlayerId: "" });
    await act(async () => newLoad.reject(new Error("合成の新版読込エラー")));
    expect(result.current).toMatchObject({ role: null, isLoading: false, loadError: "合成の新版読込エラー",
      linkedPlayers: [], tournaments: [], selectedPlayerId: "" });
  });

  it.each(["scope", "key"] as const)(
    "旧版が %s で待っている間に新版になれば、旧版の大会データ取得を始めない",
    async (delayed) => {
      const oldIndex = [{ ...tournament.index, "tournament-id": "asset-old", "asset-path": "/data/tournaments/old.json" }];
      const nextIndex = [{ ...tournament.index, "tournament-id": "asset-new", "asset-path": "/data/tournaments/new.json" }];
      const oldPlayers = [player("001", "A")];
      const nextPlayers = [player("002", "B")];
      const nextData = [{ ...tournament, index: nextIndex[0] }];
      const oldRoster = deferred<PlayerRecord[]>();
      const key = { "active-key-id": "private-v1", keys: { "private-v1": "test-key" } };
      const oldKey = deferred<typeof key>();
      mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
      mocks.loadAllPlayersForAdmin
        .mockReturnValueOnce(delayed === "scope" ? oldRoster.promise : Promise.resolve(oldPlayers))
        .mockResolvedValueOnce(nextPlayers);
      if (delayed === "key") mocks.loadPrivateDataKeys.mockReturnValueOnce(oldKey.promise);
      mocks.loadDecryptedTournamentData.mockImplementation(
        async (input: PublicTournamentIndexEntry[]) => input[0]?.["tournament-id"] === "asset-new"
          ? nextData
          : [{ ...tournament, index: oldIndex[0] }],
      );

      const { result, rerender } = renderHook(
        ({ index, revision }) => useAuthenticatedStatisticsData(user, index, revision),
        { initialProps: { index: oldIndex, revision: 1 } },
      );
      if (delayed === "key") {
        await waitFor(() => expect(mocks.loadPrivateDataKeys).toHaveBeenCalledTimes(1));
      } else {
        await waitFor(() => expect(mocks.loadAllPlayersForAdmin).toHaveBeenCalledTimes(1));
        expect(mocks.loadPrivateDataKeys).not.toHaveBeenCalled();
      }
      expect(mocks.loadDecryptedTournamentData).not.toHaveBeenCalled();
      rerender({ index: nextIndex, revision: 2 });
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.tournaments).toEqual(nextData);
      expect(result.current.selectedPlayerId).toBe("002");

      await act(async () => {
        if (delayed === "scope") oldRoster.resolve(oldPlayers);
        else oldKey.resolve(key);
      });
      expect(mocks.loadPrivateDataKeys).toHaveBeenCalledTimes(delayed === "key" ? 2 : 1);
      expect(mocks.loadDecryptedTournamentData).toHaveBeenCalledExactlyOnceWith(nextIndex, key);
      expect(result.current.tournaments).toEqual(nextData);
      expect(result.current.loadError).toBe("");
    },
  );
});
