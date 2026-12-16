import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { User } from "firebase/auth";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceShell } from "../../WorkspaceShell";
import { useWorkspaceController } from "../useWorkspaceController";

// 子画面の内部処理は別テストで検証し、ここではシェルのガードと操作の接続を確認します。
vi.mock("@workspace/features/tournaments/TournamentsView", () => ({
  TournamentsView: () => <div>大会編集</div>,
}));
vi.mock("@workspace/features/matches/MatchEntryView", () => ({
  MatchEntryView: () => <div>試合結果編集</div>,
}));
vi.mock("@workspace/features/beys/BeyRegistrationView", () => ({
  BeyRegistrationView: () => <div>ベイ登録編集</div>,
}));
vi.mock("@workspace/features/tournament-drafts/TournamentDraftPicker", () => ({
  TournamentDraftPicker: () => <div>一時保存の復元</div>,
}));
vi.mock("@workspace/features/legacy-hosting/StatisticsAdminView", () => ({
  StatisticsAdminView: () => <div>手動統計生成</div>,
}));
vi.mock("@workspace/features/legacy-hosting/HostingPublishView", () => ({
  HostingPublishView: () => <div>STATIC PUBLISH</div>,
}));
vi.mock("../useWorkspaceController", () => ({
  useWorkspaceController: vi.fn(),
}));
vi.mock("@workspace/lib/firebase", () => ({
  signOutWorkspace: vi.fn(),
}));

const user = { email: "manager@rate-sen.invalid" } as User;
const mockedController = vi.mocked(useWorkspaceController);
const connection = { mode: "static-active", apiBaseUrl: "https://preview.example.workers.dev" } as const;

describe("管理画面の読込失敗ガード", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("反映待ちはエラーや公開再送ではなく再読み込みだけを表示する", () => {
    const refresh = vi.fn(async () => {});
    mockedController.mockReturnValue({ isLoading: false, loadState: "reflecting", partsData: null,
      activeDraft: { "draft-kind": "tournament-drafts", "is-publishing": true, "commit-started": true },
      refreshData: refresh } as unknown as ReturnType<typeof useWorkspaceController>);
    render(<WorkspaceShell user={user} connection={connection} />);
    expect(screen.getByRole("status")).toHaveTextContent("公開データの反映待ちです。");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /公開.*再試行|一時保存を破棄/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "再読み込み" }));
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("確定開始済みのマスターだけ読込失敗画面から再試行できる", () => {
    const publish = vi.fn(async () => {});
    mockedController.mockReturnValue({ isLoading: false, loadState: "failed", partsData: null,
      activeDraft: { "draft-kind": "parts-drafts", "is-publishing": true, "commit-started": true },
      handlePublishMasterDraft: publish } as unknown as ReturnType<typeof useWorkspaceController>);
    render(<WorkspaceShell user={user} connection={connection} />);
    expect(screen.getByRole("button", { name: "一時保存を破棄" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "公開情報を更新（再試行）" }));
    expect(publish).toHaveBeenCalledTimes(1);
  });
  it("確定開始済み大会は読込失敗画面から固定申請で再試行できる", () => {
    const recover = vi.fn(async () => {});
    mockedController.mockReturnValue({ isLoading: false, loadState: "failed", partsData: null,
      activeDraft: { "draft-kind": "tournament-drafts", "is-publishing": true, "commit-started": true },
      handleRecoverTournamentPublication: recover } as unknown as ReturnType<typeof useWorkspaceController>);
    render(<WorkspaceShell user={user} connection={connection} />);
    expect(screen.getByRole("button", { name: "一時保存を破棄" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "大会の公開を再試行" }));
    expect(recover).toHaveBeenCalledTimes(1);
  });
  it("読込に失敗したら管理操作を表示せず、再読み込みだけを許可する", () => {
    const retry = vi.fn(async () => {});
    mockedController.mockReturnValue({
      isLoading: false,
      loadState: "failed",
      error: "月別大会JSONが見つかりません。",
      refreshData: retry,
      partsData: null,
    } as unknown as ReturnType<typeof useWorkspaceController>);

    render(<WorkspaceShell user={user} connection={connection} />);
    expect(screen.getByRole("alert")).toHaveTextContent("月別大会JSONが見つかりません");
    expect(screen.getByText(/自動保存を停止/)).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Googleで認可して公開" }))
      .not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "再読み込み" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("読込失敗画面でも復旧処理中は手動の再読込を開始できない", () => {
    const refresh = vi.fn(async () => {});
    mockedController.mockReturnValue({
      isLoading: false, loadState: "failed", partsData: null, isBusy: true, refreshData: refresh,
    } as unknown as ReturnType<typeof useWorkspaceController>);
    render(<WorkspaceShell user={user} connection={connection} />);
    const reload = screen.getByRole("button", { name: "再読み込み" });
    expect(reload).toBeDisabled();
    fireEvent.click(reload);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("ロード中は編集画面に遷移できない", () => {
    mockedController.mockReturnValue({
      isLoading: true,
      loadState: "loading",
      partsData: null,
    } as unknown as ReturnType<typeof useWorkspaceController>);

    render(<WorkspaceShell user={user} connection={connection} />);
    expect(screen.getByRole("status")).toHaveTextContent("読み込み中");
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });
});

describe("Cloudflare大会の保存・公開", () => {
  afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

  // 既存大会の編集中を再現し、公開の内部処理は実行しません。
  function setup(isBusy = false, isRecovering = false) {
    const save = vi.fn(async () => {});
    const publish = vi.fn(async () => {});
    const recover = vi.fn(async () => {});
    const refresh = vi.fn(async () => {});
    mockedController.mockReturnValue({
      isLoading: false, loadState: "ready", partsData: {}, isBusy,
      currentPage: "tournaments", selectedTournamentId: "t-1",
      data: { players: [], tournaments: [{ tournament: { "tournament-id": "t-1", "finalized-at": "2026-12-04" } }] },
      activeDraft: { "draft-kind": "tournament-drafts", "target-id": "t-1",
        "is-publishing": isRecovering, "commit-started": isRecovering },
      canEditTournament: () => true,
      handleSaveTournamentDraft: save, handleSaveCloudflarePreview: publish,
      handleRecoverTournamentPublication: recover, refreshData: refresh,
    } as unknown as ReturnType<typeof useWorkspaceController>);
    render(<WorkspaceShell user={user} connection={connection} />);
    return { save, publish, recover, refresh };
  }

  it("大会の保存欄を2ボタンに絞り、統計生成を含む公開処理を呼ぶ", async () => {
    const { save, publish } = setup();
    await screen.findByText("大会編集");
    const navigation = within(screen.getByRole("navigation", { name: "操作メニュー" }));
    expect(navigation.getByRole("button", { name: "大会" })).toHaveClass("workspace-nav__button--active");
    expect(navigation.getByRole("button", { name: "出力" })).not.toHaveClass("workspace-nav__button--active");
    const actions = within(screen.getByRole("region", { name: "大会の保存・公開" }));
    expect(actions.getAllByRole("button")).toHaveLength(2);
    expect(actions.queryByText("大会・ベイ登録・試合結果をまとめて一時保存します。")).not.toBeInTheDocument();
    expect(screen.queryByText("手動統計生成")).not.toBeInTheDocument();
    expect(screen.queryByText("STATIC PUBLISH")).not.toBeInTheDocument();
    fireEvent.click(actions.getByRole("button", { name: "一時保存" }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(publish).not.toHaveBeenCalled();
    fireEvent.click(actions.getByRole("button", { name: "公開" }));
    expect(publish).toHaveBeenCalledWith(expect.any(Function), true);
  });

  it("処理中は一時保存・公開と手動の再読込を無効化する", () => {
    const { refresh } = setup(true);
    expect(screen.getByRole("button", { name: "一時保存" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "公開" })).toBeDisabled();
    const reload = screen.getByRole("button", { name: "再読み込み" });
    expect(reload).toBeDisabled();
    fireEvent.click(reload);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("処理中でなければ既存の再読込を実行する", () => {
    const { refresh } = setup();
    const reload = screen.getByRole("button", { name: "再読み込み" });
    expect(reload).toBeEnabled();
    fireEvent.click(reload);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("確定開始後は新規公開を表示せず、固定申請の再試行だけを許可する", () => {
    const { recover } = setup(false, true);
    expect(screen.queryByRole("region", { name: "大会の保存・公開" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "大会の公開を再試行" }));
    expect(recover).toHaveBeenCalledTimes(1);
  });
});

it("パーツの取得が終わっていなければ他の読込状態が完了でも編集を表示しない", () => {
  const refresh = vi.fn(async () => {});
  mockedController.mockReturnValue({
    isLoading: false, loadState: "ready", partsData: null, refreshData: refresh,
  } as unknown as ReturnType<typeof useWorkspaceController>);
  render(<WorkspaceShell user={user} connection={connection} />);
  expect(screen.getByRole("alert")).toHaveTextContent("管理データを読み込めませんでした。");
  expect(screen.queryByRole("navigation", { name: "操作メニュー" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "再読み込み" }));
  expect(refresh).toHaveBeenCalledTimes(1);
});

describe("通常の管理画面の役割別表示", () => {
  afterEach(cleanup);

  it.each(["admin", "super-admin"] as const)("確定データ読込後、%s に合うメニューを表示する", role => {
    const access = { uid: "synthetic-manager", role };
    mockedController.mockReturnValue({
      isLoading: false, loadState: "ready", isBusy: false, currentPage: "tournaments",
      partsData: {}, data: { tournaments: [], notices: [], players: [] },
    } as unknown as ReturnType<typeof useWorkspaceController>);
    render(<WorkspaceShell user={user} access={access} connection={connection} />);

    const nav = within(screen.getByRole("navigation", { name: "操作メニュー" }));
    for (const name of ["出力", "選手", "大会"]) {
      expect(nav.getByRole("button", { name, exact: true })).toBeVisible();
    }
    for (const name of ["パーツ管理", "お知らせ", "管理者"]) {
      const button = nav.queryByRole("button", { name, exact: true });
      if (role === "super-admin") expect(button).toBeVisible();
      else expect(button).not.toBeInTheDocument();
    }
    const restore = screen.queryByRole("button", { name: "クラウドから端末復元" });
    if (role === "super-admin") expect(restore).toBeVisible();
    else expect(restore).not.toBeInTheDocument();
    expect(mockedController).toHaveBeenCalledWith(access, connection);
  });
});
