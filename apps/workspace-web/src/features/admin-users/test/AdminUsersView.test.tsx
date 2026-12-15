import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode } from "react";
import type { PlayerRecord } from "@shared/types";
import { AdminUsersView } from "../AdminUsersView";
import { StaticAdminUsersView } from "../StaticAdminUsersView";

/** Firestoreへの実通信は行わず、選手アカウントへの権限付与要求を確認します。 */
const mocks = vi.hoisted(() => ({
  listAdminUsers: vi.fn(),
  loadCurrentAdminPlayers: vi.fn(),
  grantAdminRoleToPlayer: vi.fn(),
  updateAdminUser: vi.fn(),
}));

vi.mock("@workspace/lib/firebase/adminUsers", () => ({
  listAdminUsers: mocks.listAdminUsers,
  loadCurrentAdminPlayers: mocks.loadCurrentAdminPlayers,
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

  it("名簿切替後に前の原本が届いても、現在の候補だけを表示し管理者一覧を取り直さない", async () => {
    const oldRoster = [player("p1", "旧候補", "uid-a", "login-a")];
    const currentRoster = [player("p2", "新候補", "uid-b", "login-b")];
    let finishOld!: (players: PlayerRecord[]) => void;
    mocks.loadCurrentAdminPlayers
      .mockReturnValueOnce(new Promise<PlayerRecord[]>(resolve => { finishOld = resolve; }))
      .mockResolvedValueOnce(currentRoster);

    const { rerender } = render(<StaticAdminUsersView currentUid="super" players={oldRoster} />);
    expect(mocks.listAdminUsers).not.toHaveBeenCalled();
    rerender(<StaticAdminUsersView currentUid="super" players={currentRoster} />);
    expect(await screen.findByRole("option", { name: /新候補/ })).toBeInTheDocument();
    expect(mocks.listAdminUsers).toHaveBeenCalledTimes(1);

    await act(async () => { finishOld(oldRoster); });
    expect(mocks.loadCurrentAdminPlayers.mock.calls).toEqual([[oldRoster], [currentRoster]]);
    expect(mocks.listAdminUsers).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("option", { name: /新候補/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /旧候補/ })).not.toBeInTheDocument();
    expect(mocks.grantAdminRoleToPlayer).not.toHaveBeenCalled();
    expect(mocks.updateAdminUser).not.toHaveBeenCalled();
  });

  it("同じ閲覧者と名簿参照の再描画では取得を増やさず、管理者画面に再入場すると原本と一覧を再取得する", async () => {
    const roster = [player("p1", "合成候補", "uid-a", "login-a")];
    mocks.loadCurrentAdminPlayers.mockResolvedValueOnce(roster).mockResolvedValueOnce(roster);
    const view = () => <StaticAdminUsersView currentUid="super" players={roster} />;
    const { rerender } = render(view());
    const candidate = { name: /合成候補/ };
    expect(await screen.findByRole("option", candidate)).toBeInTheDocument();
    expect(mocks.loadCurrentAdminPlayers).toHaveBeenCalledTimes(1);
    expect(mocks.listAdminUsers).toHaveBeenCalledTimes(1);

    rerender(view());
    expect(screen.getByRole("option", candidate)).toBeInTheDocument();
    expect(mocks.loadCurrentAdminPlayers).toHaveBeenCalledTimes(1);
    expect(mocks.listAdminUsers).toHaveBeenCalledTimes(1);

    rerender(<></>);
    expect(screen.queryByRole("option", candidate)).not.toBeInTheDocument();
    rerender(view());
    expect(await screen.findByRole("option", candidate)).toBeInTheDocument();
    expect(mocks.loadCurrentAdminPlayers).toHaveBeenCalledTimes(2);
    expect(mocks.listAdminUsers).toHaveBeenCalledTimes(2);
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

  it("一覧を確認できるまで候補を出さず、失敗時は再読み込みできる", async () => {
    let failInitialLoad!: (error: Error) => void;
    mocks.listAdminUsers.mockImplementationOnce(() => new Promise((_, reject) => {
      failInitialLoad = reject;
    }));
    const eligible = player("p1", "選手A", "uid-a", "login-a");
    render(<AdminUsersView currentUid="super" players={[eligible]} />);
    expect(screen.getByLabelText("管理者権限を付与する選手")).toBeDisabled();
    expect(screen.queryByRole("option", { name: /選手A/ })).not.toBeInTheDocument();
    expect(screen.queryByText("管理者アカウントがありません。")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("管理者一覧を読み込み中");

    failInitialLoad(new Error("一覧の取得に失敗"));
    expect(await screen.findByRole("alert")).toHaveTextContent("一覧の取得に失敗");
    expect(screen.getByLabelText("管理者権限を付与する選手")).toBeDisabled();
    expect(screen.queryByRole("option", { name: /選手A/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "管理者一覧を再読み込み" }));
    expect(await screen.findByRole("option", { name: /選手A/ })).toBeInTheDocument();
    expect(screen.getByLabelText("管理者権限を付与する選手")).toBeEnabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.grantAdminRoleToPlayer).not.toHaveBeenCalled();
  });
  it("候補の元情報が空の理由で失敗したら読込中のままにせず、再取得まで操作を出さない", async () => {
    const roster = [player("p1", "選手A", "uid-a", "login-a")];
    mocks.loadCurrentAdminPlayers.mockRejectedValueOnce(new Error())
      .mockResolvedValueOnce(roster);
    render(<StaticAdminUsersView currentUid="super" players={roster} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("認証原本を取得できませんでした");
    expect(screen.queryByText(/現在の認証情報を取得しています/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("管理者権限を付与する選手")).not.toBeInTheDocument();
    expect(mocks.listAdminUsers).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "管理者候補の認証情報を再読み込み" }));
    expect(await screen.findByRole("option", { name: /選手A/ })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.loadCurrentAdminPlayers).toHaveBeenCalledTimes(2);
    expect(mocks.grantAdminRoleToPlayer).not.toHaveBeenCalled();
  });

  it("空白の理由で一覧が取得できなくても、失敗を明示し操作を閉じたままにする", async () => {
    mocks.listAdminUsers.mockRejectedValueOnce(new Error("　"));
    render(<AdminUsersView currentUid="super" players={[player("p1", "選手A", "uid-a", "login-a")]} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("管理者一覧を取得できませんでした");
    expect(screen.getByLabelText("管理者権限を付与する選手")).toBeDisabled();
    expect(screen.queryByRole("option", { name: /選手A/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "管理者一覧を再読み込み" }));
    expect(await screen.findByRole("option", { name: /選手A/ })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.grantAdminRoleToPlayer).not.toHaveBeenCalled();
  });

  it("操作が空の理由で失敗しても選んだ対象を保ち、自動再送せず失敗を案内する", async () => {
    mocks.grantAdminRoleToPlayer.mockRejectedValueOnce(new Error());
    const eligible = player("p1", "選手A", "uid-a", "login-a");
    render(<AdminUsersView currentUid="super" players={[eligible]} />);
    await screen.findByRole("option", { name: /選手A/ });
    const selector = screen.getByLabelText("管理者権限を付与する選手");
    fireEvent.change(selector, { target: { value: "p1" } });
    fireEvent.click(screen.getByRole("button", { name: "選手に管理者権限を付与" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("選手に管理者権限を付与できませんでした");
    expect(selector).toHaveValue("p1");
    expect(mocks.grantAdminRoleToPlayer).toHaveBeenCalledExactlyOnceWith(eligible, "admin");
    expect(screen.queryByText(/管理者権限を付与しました/)).not.toBeInTheDocument();
  });

  it("後から到着した古い一覧の取得エラーを表示しない", async () => {
    let failOldLoad!: (error: Error) => void;
    mocks.listAdminUsers.mockImplementationOnce(() => new Promise((_, reject) => {
      failOldLoad = reject;
    }));
    render(<StrictMode><AdminUsersView currentUid="super" players={[player("p1", "選手A", "uid-a", "login-a")]} /></StrictMode>);
    expect(await screen.findByRole("option", { name: /選手A/ })).toBeInTheDocument();

    await act(async () => { failOldLoad(new Error("古い一覧のエラー")); });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: /選手A/ })).toBeInTheDocument();
  });
});

it("閲覧者を切り替えた時点で管理者候補を取り直し、前の一覧を使わない", async () => {
  vi.clearAllMocks();
  const source = [player("p1", "合成名簿", "", "")];
  const old = [player("p1", "前の候補", "fixture-old", "fixture-old-login")];
  const next = [player("p1", "現在の候補", "fixture-current", "fixture-current-login")];
  let deliver!: (players: PlayerRecord[]) => void;
  mocks.loadCurrentAdminPlayers.mockResolvedValueOnce(old)
    .mockReturnValueOnce(new Promise(resolve => { deliver = resolve; }));
  mocks.listAdminUsers.mockResolvedValue([]);
  const { rerender } = render(<StaticAdminUsersView currentUid="fixture-viewer-a" players={source} />);
  expect(await screen.findByRole("option", { name: /前の候補/ })).toBeInTheDocument();
  rerender(<StaticAdminUsersView currentUid="fixture-viewer-b" players={source} />);
  expect(screen.queryByRole("option", { name: /前の候補/ })).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("現在の認証情報を取得しています");
  expect(mocks.loadCurrentAdminPlayers).toHaveBeenCalledTimes(2);
  await act(async () => deliver(next));
  expect(await screen.findByRole("option", { name: /現在の候補/ })).toBeInTheDocument();
  expect(screen.queryByRole("option", { name: /前の候補/ })).not.toBeInTheDocument();
  expect(mocks.grantAdminRoleToPlayer).not.toHaveBeenCalled();
});
