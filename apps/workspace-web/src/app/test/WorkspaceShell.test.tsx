import { fireEvent, render, screen } from "@testing-library/react";
import type { User } from "firebase/auth";
import { describe, expect, it, vi } from "vitest";
import { WorkspaceShell } from "../../WorkspaceShell";
import { useWorkspaceController } from "../useWorkspaceController";

// 重い管理画面自体は表示せず、読込失敗時のガードだけを検証します。
vi.mock("../useWorkspaceController", () => ({
  useWorkspaceController: vi.fn(),
}));
vi.mock("@workspace/lib/firebase", () => ({
  signOutWorkspace: vi.fn(),
}));

const user = { email: "manager@rate-sen.invalid" } as User;
const mockedController = vi.mocked(useWorkspaceController);

describe("管理画面の読込失敗ガード", () => {
  it("読込に失敗したら管理操作を表示せず、再読み込みだけを許可する", () => {
    const retry = vi.fn(async () => {});
    mockedController.mockReturnValue({
      isLoading: false,
      loadState: "failed",
      error: "月別大会JSONが見つかりません。",
      refreshData: retry,
      partsData: null,
    } as unknown as ReturnType<typeof useWorkspaceController>);

    render(<WorkspaceShell user={user} />);
    expect(screen.getByRole("alert")).toHaveTextContent("月別大会JSONが見つかりません");
    expect(screen.getByText(/自動保存を停止/)).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Googleで認可して公開" }))
      .not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "再読み込み" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("ロード中は編集画面に遷移できない", () => {
    mockedController.mockReturnValue({
      isLoading: true,
      loadState: "loading",
      partsData: null,
    } as unknown as ReturnType<typeof useWorkspaceController>);

    render(<WorkspaceShell user={user} />);
    expect(screen.getByRole("status")).toHaveTextContent("読み込み中");
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });
});
