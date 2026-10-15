import { act, renderHook, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayerRecord, PublicTournamentIndexEntry } from "@shared/types";

const mocks = vi.hoisted(() => ({
  loadPersonalAccount: vi.fn(),
  loadLinkedPlayers: vi.fn(),
  loadAllPlayersForAdmin: vi.fn(),
  hasPublicControlAccess: vi.fn(),
  loadPrivateDataKeys: vi.fn(),
  loadDecryptedTournamentData: vi.fn(),
}));

vi.mock("@public/lib/firebase", () => ({
  loadPersonalAccount: mocks.loadPersonalAccount,
  loadLinkedPlayers: mocks.loadLinkedPlayers,
  loadAllPlayersForAdmin: mocks.loadAllPlayersForAdmin,
  hasPublicControlAccess: mocks.hasPublicControlAccess,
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

  it("管理者は統計でも全プレイヤーを選択できる", async () => {
    const players = [player("001", "A"), player("002", "B")];
    mocks.hasPublicControlAccess.mockResolvedValue(true);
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
    mocks.hasPublicControlAccess.mockResolvedValue(false);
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
});
