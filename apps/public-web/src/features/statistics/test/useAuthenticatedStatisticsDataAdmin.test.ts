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

const user = { uid: "viewer-uid" } as User;
const tournamentIndex: PublicTournamentIndexEntry[] = [];

function player(id: string, name: string, firebaseUid = ""): PlayerRecord {
  return {
    "management-id": id,
    "player-name": name,
    "is-anonymous": false,
    "login-id": "shared-login",
    "firebase-uid": firebaseUid,
    "is-active": true,
    "is-rating-participant": true,
    "is-login-enabled": true,
    "created-at": "2026-10-15T00:00:00.000Z",
    "updated-at": "2026-10-15T00:00:00.000Z",
  };
}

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
    { role: "admin", message: "担当する公開大会の参加選手がまだ登録されていません。" },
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
  });

  it("管理者は統計でも全プレイヤーを選択できる", async () => {
    const players = [player("001", "A"), player("002", "B")];
    mocks.loadPublicWorkspaceRole.mockResolvedValue("super-admin");
    mocks.loadAllPlayersForAdmin.mockResolvedValue(players);

    const { result } = renderHook(() => useAuthenticatedStatisticsData(user, tournamentIndex));

    await waitFor(() => expect(result.current.linkedPlayers).toHaveLength(2));
    expect(result.current.isAdmin).toBe(true);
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
    expect(result.current.isAdmin).toBe(false);
    expect(result.current.selectedPlayerId).toBe("001");

    act(() => result.current.setSelectedPlayerId("002"));
    expect(result.current.selectedPlayerId).toBe("002");
  });
  it("通常管理者は自分の公開大会の参加者だけを統計で選べる", async () => {
    const players = [player("001", "A"), player("002", "B"), player("003", "C")];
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
      "participant-ids": ["003"],
      "top-four": [],
    }];
    mocks.loadPublicWorkspaceRole.mockResolvedValue("admin");
    mocks.loadAllPlayersForAdmin.mockResolvedValue(players);

    const { result } = renderHook(() => useAuthenticatedStatisticsData(user, index));
    await waitFor(() => expect(result.current.linkedPlayers).toHaveLength(2));
    expect(result.current.linkedPlayers.map((item) => item["management-id"])).toEqual(["001", "002"]);
    expect(mocks.loadDecryptedTournamentData.mock.calls[0][0]).toEqual([index[0]]);
  });

});
