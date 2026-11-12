import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayerRecord } from "@shared/types";
import { AdminUsersView } from "../AdminUsersView";

/** Firestoreへの実通信は行わず、選手アカウントへの権限付与要求を確認します。 */
const mocks = vi.hoisted(() => ({
  listAdminUsers: vi.fn(),
  grantAdminRoleToPlayer: vi.fn(),
  updateAdminUser: vi.fn(),
}));

vi.mock("@workspace/lib/firebase/adminUsers", () => ({
  listAdminUsers: mocks.listAdminUsers,
  grantAdminRoleToPlayer: mocks.grantAdminRoleToPlayer,
  updateAdminUser: mocks.updateAdminUser,
}));

function player(
  managementId: string,
  name: string,
  uid: string,
  loginId: string,
): PlayerRecord {
  return {
    "management-id": managementId,
    "player-name": name,
    "is-anonymous": false,
    "login-id": loginId,
    "firebase-uid": uid,
    "is-active": true,
    "is-rating-participant": true,
    "is-login-enabled": true,
    "created-at": "",
    "updated-at": "",
  };
}

describe("AdminUsersView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listAdminUsers.mockResolvedValue([]);
    mocks.grantAdminRoleToPlayer.mockResolvedValue(undefined);
  });

  it("登録済みの選手を指定すると、既存UIDへ管理者権限を付与する", async () => {
    const selectedPlayer = player("p1", "選手A", "uid-a", "login-a");
    render(<AdminUsersView currentUid="super" players={[selectedPlayer]} />);
    const selector = screen.getByLabelText("管理者権限を付与する選手");
    await waitFor(() => expect(screen.getByRole("option", { name: /選手A/ })).toBeInTheDocument());

    fireEvent.change(selector, { target: { value: "p1" } });
    expect(screen.getByText(/このIDを共有する選手全員に同じ管理者権限/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "選手に管理者権限を付与" }));

    await waitFor(() => expect(mocks.grantAdminRoleToPlayer).toHaveBeenCalledWith(selectedPlayer, "admin"));
    expect(screen.getByText(/管理者権限を付与しました/)).toBeInTheDocument();
  });

  it("UID未発行の選手と無効なログインは管理者候補に出さない", async () => {
    const noUid = player("p2", "発行待ち", "", "pending");
    const loginDisabled = { ...player("p3", "ログイン停止", "uid-c", "login-c"), "is-login-enabled": false };
    render(<AdminUsersView currentUid="super" players={[noUid, loginDisabled]} />);
    await waitFor(() => expect(mocks.listAdminUsers).toHaveBeenCalled());

    expect(screen.queryByRole("option", { name: /発行待ち/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /ログイン停止/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "選手に管理者権限を付与" })).toBeDisabled();
  });

  it("同一UIDを共有する複数選手は管理者候補を1アカウントにまとめる", async () => {
    const players = [
      player("p1", "選手A", "shared-uid", "same-login"),
      player("p2", "選手B", "shared-uid", "same-login"),
    ];
    render(<AdminUsersView currentUid="super" players={players} />);
    await waitFor(() => expect(mocks.listAdminUsers).toHaveBeenCalled());

    expect(screen.getByRole("option", { name: /選手A/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /選手B/ })).not.toBeInTheDocument();
  });
});
