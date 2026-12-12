import { act, render, screen, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import type { WorkspaceAccess } from "@shared/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthGate } from "../AuthGate";
import { loadWorkspaceAccess, observeWorkspaceUser, signOutWorkspace } from "@workspace/lib/firebase";

// Firebaseには接続せず、合成の画面状態だけを確認します。
vi.mock("@workspace/lib/firebase", () => ({
  observeWorkspaceUser: vi.fn(),
  loadWorkspaceAccess: vi.fn(),
  signInWorkspace: vi.fn(),
  signOutWorkspace: vi.fn(),
}));

const observe = vi.mocked(observeWorkspaceUser);
const loadAccess = vi.mocked(loadWorkspaceAccess);
const unsubscribe = vi.fn();
let emitUser: (user: User | null) => void;
const fixtureUser = { uid: "fixture-user" } as User;
const fixtureAccess = { uid: fixtureUser.uid, role: "admin" } satisfies WorkspaceAccess;

beforeEach(() => {
  vi.resetAllMocks();
  observe.mockImplementation((listener) => {
    emitUser = listener;
    listener(null);
    return unsubscribe;
  });
  vi.mocked(signOutWorkspace).mockResolvedValue(undefined);
});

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

describe("管理画面の認証表示", () => {
  it("確認中はログイン済み画面を表示せず、確認後に現在の権限を渡す", async () => {
    let finish!: (access: WorkspaceAccess) => void;
    loadAccess.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    render(<AuthGate>{(_user, access) => <p>{access.role}</p>}</AuthGate>);
    act(() => emitUser(fixtureUser));
    expect(screen.getByRole("status")).toHaveTextContent("確認中");
    expect(screen.queryByText("admin")).not.toBeInTheDocument();
    await act(async () => { finish(fixtureAccess); });
    expect(screen.getByText("admin")).toBeInTheDocument();
  });

  it("ログアウト通知が届いたら確認中表示を解除する", async () => {
    let finish!: (access: WorkspaceAccess) => void;
    loadAccess.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    render(<AuthGate>{() => <p>合成の管理画面</p>}</AuthGate>);
    act(() => emitUser(fixtureUser));
    expect(screen.getByRole("status")).toHaveTextContent("確認中");
    act(() => emitUser(null));
    expect(screen.getByRole("heading", { name: "認証が必要です" })).toBeInTheDocument();
    await act(async () => { finish(fixtureAccess); });
    expect(screen.getByRole("heading", { name: "認証が必要です" })).toBeInTheDocument();
  });
});
