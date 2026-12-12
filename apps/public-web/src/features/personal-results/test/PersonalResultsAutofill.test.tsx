import { fireEvent, render, screen } from "@testing-library/react";
import type { User } from "firebase/auth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicDataBundle } from "@public/lib/publicData";
import { PersonalResultsView } from "../PersonalResultsView";

// Firebaseへ接続せず、フォームと合成の読込表示を確認します。
const dataState = vi.hoisted(() => ({ isLoading: false, loadError: "" }));
beforeEach(() => { dataState.isLoading = false; dataState.loadError = ""; });
vi.mock("../usePersonalResultsData", () => ({
  usePersonalResultsData: () => ({
    linkedPlayers: [],
    selectedPlayerId: "",
    setSelectedPlayerId: vi.fn(),
    personalData: null,
    isAdmin: false,
    ...dataState,
  }),
}));

// 未ログイン画面に必要な公開データの形だけを用意します。
const publicData = {
  players: { players: [] },
  parts: { parts: [] },
  tournaments: { tournaments: [] },
} as unknown as PublicDataBundle;

describe("一般サイトのパスワード自動入力", () => {
  it("通常ログインでユーザーID・パスワードの属性を明示する", () => {
    // 既存の通常ログイン画面に対して入力欄の属性を検証します。
    render(<PersonalResultsView firebaseError="" publicData={publicData} user={null} />);

    const username = screen.getByRole("textbox", { name: "ログインID" });
    const password = document.querySelector<HTMLInputElement>('input[type="password"]');

    expect(username).toHaveAttribute("id", "login-id");
    expect(username).toHaveAttribute("name", "username");
    expect(username).toHaveAttribute("autocomplete", "username");

    expect(password).toBeInTheDocument();
    expect(password).toHaveAttribute("id", "current-password");
    expect(password).toHaveAttribute("name", "password");
    expect(password).toHaveAttribute("autocomplete", "current-password");
  });

  it("初回パスワード設定でも新しいパスワード用の属性を維持する", () => {
    // 画面切替後のユーザーID・新規パスワード・確認欄を検証します。
    render(<PersonalResultsView firebaseError="" publicData={publicData} user={null} />);
    fireEvent.click(screen.getByRole("button", { name: "パスワード未設定の方はこちら" }));

    expect(screen.getByRole("textbox", { name: "ログインID" })).toHaveAttribute("name", "username");

    const inputs = document.querySelectorAll<HTMLInputElement>('input[type="password"]');
    expect(inputs).toHaveLength(2);
    expect(inputs[0]).toHaveAttribute("id", "new-password");
    expect(inputs[0]).toHaveAttribute("name", "new-password");
    expect(inputs[0]).toHaveAttribute("autocomplete", "new-password");
    expect(inputs[1]).toHaveAttribute("id", "confirm-new-password");
    expect(inputs[1]).toHaveAttribute("name", "confirm-new-password");
    expect(inputs[1]).toHaveAttribute("autocomplete", "new-password");
  });
});

it("戦績の確認中と読込失敗を別の表示として伝える", () => {
  const user = { uid: "fixture-viewer", email: "fixture@fixture.invalid" } as User;
  dataState.isLoading = true;
  const { rerender } = render(<PersonalResultsView firebaseError="" publicData={publicData} user={user} />);
  expect(screen.getByRole("status")).toHaveTextContent("月別戦績データを読み込んでいます");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  dataState.isLoading = false;
  dataState.loadError = "合成通信エラー";
  rerender(<PersonalResultsView firebaseError="" publicData={publicData} user={user} />);
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("合成通信エラー");
});
