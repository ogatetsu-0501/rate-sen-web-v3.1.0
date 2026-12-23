import { fireEvent, render, screen, within } from "@testing-library/react";
import type { User } from "firebase/auth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceRole } from "@shared/types";
import type { PublicDataBundle } from "@public/lib/publicData";
import type { LoadedPersonalData } from "../types";
import { PersonalResultsView } from "../PersonalResultsView";
import { personalResultsFixture } from "./fixtures/personalResults";

// Firebaseへ接続せず、フォームと合成の読込表示を確認します。
const setInitialPassword = vi.hoisted(() => vi.fn());
vi.mock("../initialPassword", () => ({ setInitialPasswordForLoginId: setInitialPassword }));
const dataState = vi.hoisted(() => ({ role: null as WorkspaceRole | null, isLoading: false, loadError: "", personalData: null as LoadedPersonalData | null }));
beforeEach(() => { dataState.role = null; dataState.isLoading = false; dataState.loadError = ""; dataState.personalData = null; });
vi.mock("../usePersonalResultsData", () => ({
  usePersonalResultsData: () => ({
    linkedPlayers: [],
    selectedPlayerId: "",
    setSelectedPlayerId: vi.fn(),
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

it("読込完了後の戦績は大会順・対戦順と0点／変動なし／未取得を区別する", () => {
  const [latest, earlier] = personalResultsFixture.tournaments;
  const recent: LoadedPersonalData["tournaments"][number] = {
    ...latest,
    privateData: {
      ...latest.privateData,
      results: { ...latest.privateData.results, "m-2f": [4, 0] },
      "rating-changes-by-match": { "m-2q": { "player-a": 0, "player-b": -12 } },
    },
  };
  const previous: LoadedPersonalData["tournaments"][number] = {
    ...earlier,
    privateData: { ...earlier.privateData, "bey-entries": {} },
  };
  const user = { uid: "fixture-viewer", email: "fixture@fixture.invalid" } as User;
  const view = () => <PersonalResultsView firebaseError="" publicData={publicData} user={user} />;
  dataState.personalData = { playerId: "player-a", tournaments: [previous, recent] };
  dataState.isLoading = true;
  const { rerender } = render(view());
  expect(screen.queryByRole("heading", { name: "過去の戦績" })).not.toBeInTheDocument();

  dataState.isLoading = false;
  rerender(view());
  const [first, second] = screen.getAllByRole("article");
  expect(within(first).getByRole("heading", { name: "大会2" })).toBeInTheDocument();
  expect(within(second).getByRole("heading", { name: "大会1" })).toBeInTheDocument();
  expect(within(first).getByText("2試合 / 1勝1敗 / 1位")).toBeInTheDocument();
  expect(within(first).getByText("#1 blade-a / ratchet-a / bit-a")).toBeInTheDocument();
  expect(within(second).getByText("この大会ではベイ登録なし")).toBeInTheDocument();
  const [, matchOne, matchTwo] = within(first).getAllByRole("row");
  expect(within(matchOne).getByText("Aグループ・予選")).toBeInTheDocument();
  expect(within(matchTwo).getByText("決勝")).toBeInTheDocument();
  expect(within(matchOne).getByRole("rowheader", { name: "player-b" })).toBeInTheDocument();
  expect(within(matchOne).getByText("勝ち")).toHaveClass("result-badge--win");
  expect(within(matchOne).getByText("±0")).toBeInTheDocument();
  expect(within(matchOne).getByText("-12").parentElement).toHaveClass("personal-value--down");
  expect(within(matchOne).getByText("#1 opponent-only / ratchet-z / bit-z")).toBeInTheDocument();
  expect(within(matchTwo).getByText("0 - 4")).toBeInTheDocument();
  expect(within(matchTwo).getByText("負け")).toHaveClass("result-badge--loss");
  expect(within(matchTwo).getAllByText("—")).toHaveLength(2);

  dataState.personalData = { playerId: "player-a", tournaments: [] };
  rerender(view());
  expect(screen.getByText("戦績はまだありません。")).toBeInTheDocument();
  expect(screen.queryByRole("article")).not.toBeInTheDocument();
});

it.each([
  ["admin", "本人と担当する公開大会の参加選手について、過去の全戦績を閲覧できます。"],
  ["super-admin", "全プレイヤーの個人戦績を閲覧できます。"],
] as const)("個人戦績の閲覧案内は %s の取得範囲と一致する", (role, message) => {
  const user = { uid: "fixture-role", email: "fixture@fixture.invalid" } as User;
  dataState.role = role;
  render(<PersonalResultsView firebaseError="" publicData={publicData} user={user} />);
  expect(screen.getByRole("heading", { name: "個人戦績" })).toBeInTheDocument();
  expect(screen.getByText(/本人としてログインする機能ではありません/)).toHaveTextContent(message);
});

it("初回設定の確認が違えば開始せず、応答に理由がない失敗も案内する", async () => {
  setInitialPassword.mockReset().mockRejectedValueOnce(new Error("　"));
  render(<PersonalResultsView firebaseError="" publicData={publicData} user={null} />);
  fireEvent.click(screen.getByRole("button", { name: "パスワード未設定の方はこちら" }));
  fireEvent.change(screen.getByRole("textbox", { name: "ログインID" }), { target: { value: "fixture" } });
  fireEvent.change(screen.getByLabelText("新しいパスワード", { exact: true }), { target: { value: "fixture-pass" } });
  const confirmation = screen.getByLabelText("新しいパスワード確認");
  fireEvent.change(confirmation, { target: { value: "other-fixture" } });
  const submit = screen.getByRole("button", { name: "パスワードを設定してログイン" });
  fireEvent.click(submit);
  expect(screen.getByText("パスワード確認が一致していません。")).toBeInTheDocument();
  expect(setInitialPassword).not.toHaveBeenCalled();
  fireEvent.change(confirmation, { target: { value: "fixture-pass" } });
  fireEvent.click(submit);
  expect(await screen.findByRole("alert")).toHaveTextContent("初回パスワードを設定できませんでした。");
  expect(confirmation).toHaveValue("fixture-pass");
  expect(setInitialPassword).toHaveBeenCalledExactlyOnceWith("fixture", "fixture-pass");
});
