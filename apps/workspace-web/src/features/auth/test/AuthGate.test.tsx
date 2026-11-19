import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AuthGate } from "../AuthGate";

// Firebaseに接続せず、未ログイン状態だけを再現します。
vi.mock("@workspace/lib/firebase", () => ({
  observeWorkspaceUser: (listener: (user: null) => void) => {
    listener(null);
    return () => {};
  },
  loadWorkspaceAccess: vi.fn(),
  signInWorkspace: vi.fn(),
  signOutWorkspace: vi.fn(),
}));

describe("管理者ログインのパスワード自動入力", () => {
  it("ユーザーIDとパスワードの入力属性を明示する", async () => {
    // 認証処理を動かさず、ログインフォームのHTML属性だけを確認します。
    render(<AuthGate>{() => <div>認証済み</div>}</AuthGate>);

    const username = await screen.findByRole("textbox", { name: "ユーザーID" });
    const password = document.querySelector<HTMLInputElement>('input[type="password"]');

    expect(username).toBeInTheDocument();
    expect(username).toHaveAttribute("id", "login-id");
    expect(username).toHaveAttribute("name", "username");
    expect(username).toHaveAttribute("autocomplete", "username");

    expect(password).toBeInTheDocument();
    expect(password).toHaveAttribute("id", "current-password");
    expect(password).toHaveAttribute("name", "password");
    expect(password).toHaveAttribute("autocomplete", "current-password");

    // パスワード欄も既存どおりログインフォームの中にあることを検証します。
    await waitFor(() => expect(screen.getByRole("button", { name: "続行" })).toBeInTheDocument());
  });
});
