import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TeamBuilder } from "../TeamBuilder";

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

it("空の結果通知欄を維持し、チーム分けと取り消しの結果を同じ欄で伝える", () => {
  window.localStorage.setItem("beyrate-team-builder-history-v1", JSON.stringify([
    { id: "old", date: "2000-01-01", createdAt: "2000-01-01T00:00:00Z", teams: [["01"], ["02"]] },
  ]));
  render(<TeamBuilder players={[
    { "player-id": "01", "public-name": "テスト選手A", "is-active": true },
    { "player-id": "02", "public-name": "テスト選手B", "is-active": true },
  ]} />);
  const status = screen.getByRole("status");
  expect(status).toBeEmptyDOMElement();

  fireEvent.click(screen.getByRole("button", { name: "表示中を全選択" }));
  fireEvent.click(screen.getByRole("button", { name: "ランダムにチーム分け" }));
  expect(screen.getByRole("status")).toBe(status);
  expect(status).toHaveTextContent("第1回を記録しました。");
  fireEvent.click(screen.getByRole("button", { name: "もう一度チーム分け（第2回）" }));
  expect(status).toHaveTextContent("第2回を記録しました。");

  fireEvent.click(screen.getByRole("button", { name: "直前の結果を取り消す" }));
  expect(screen.getByRole("status")).toBe(status);
  expect(status).toHaveTextContent("直前のチーム分けを取り消しました。");
  expect(screen.getByRole("button", { name: "本日のチーム分け履歴（1回）" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "直前の結果を取り消す" }));
  expect(screen.queryByRole("region", { name: "最新のチーム分け結果" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /本日のチーム分け履歴/ })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "ランダムにチーム分け" })).toBeEnabled();
});

it("検索結果の一括選択と、絞り込みを変えた後の選択状態を維持する", () => {
  render(<TeamBuilder players={[
    { "player-id": "01", "public-name": "Alpha", "is-active": true },
    { "player-id": "02", "public-name": "Beta", "is-active": true },
  ]} />);
  const search = screen.getByRole("textbox", { name: "選手を検索" });
  fireEvent.change(search, { target: { value: "  ALPH  " } });
  expect(screen.queryByRole("checkbox", { name: /Beta/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "表示中を全選択" }));
  expect(screen.getByRole("checkbox", { name: /Alpha/ })).toBeChecked();
  fireEvent.change(search, { target: { value: " " } });
  expect(screen.getByRole("checkbox", { name: /Alpha/ })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: /Beta/ })).not.toBeChecked();
});

it("チーム数は有効な候補だけを反映し、参加者を減らしても選んだチーム数は勝手に変えない", () => {
  render(<TeamBuilder players={[
    { "player-id": "01", "public-name": "Alpha", "is-active": true },
    { "player-id": "02", "public-name": "Beta", "is-active": true },
    { "player-id": "03", "public-name": "Gamma", "is-active": true },
    { "player-id": "04", "public-name": "Delta", "is-active": true },
  ]} />);
  fireEvent.click(screen.getByRole("button", { name: "表示中を全選択" }));
  const teams = screen.getByRole("combobox", { name: "チーム数" });
  fireEvent.change(teams, { target: { value: "3" } });
  expect(teams).toHaveValue("3");

  fireEvent.change(teams, { target: { value: "5" } });
  expect(teams).toHaveValue("3");
  fireEvent.change(teams, { target: { value: "" } });
  expect(teams).toHaveValue("3");

  fireEvent.click(screen.getByRole("checkbox", { name: /Gamma/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Delta/ }));
  expect(teams).toHaveValue("3");
  expect(screen.getByRole("button", { name: "ランダムにチーム分け" })).toBeDisabled();
  expect(screen.getByText("チーム数以上の参加者を選択してください。")).toBeInTheDocument();

  fireEvent.change(teams, { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "ランダムにチーム分け" }));
  expect(screen.getByRole("status")).toHaveTextContent("第1回を記録しました。");
});

it("12チームを選べるのは12人以上を選んだ場合だけ", () => {
  render(<TeamBuilder players={Array.from({ length: 12 }, (_, index) => ({
    "player-id": String(index + 1),
    "public-name": `テスト選手${String(index + 1).padStart(2, "0")}`,
    "is-active": true,
  }))} />);
  const teams = screen.getByRole("combobox", { name: "チーム数" });
  expect(teams).toHaveValue("2");
  expect(screen.getAllByRole("option").map(option => option.textContent)).toEqual(
    Array.from({ length: 11 }, (_, index) => `${index + 2}チーム`),
  );
  const max = screen.getByRole("option", { name: "12チーム" });
  expect(max).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "表示中を全選択" }));
  expect(max).toBeEnabled();
  fireEvent.change(teams, { target: { value: "12" } });

  fireEvent.click(screen.getByRole("checkbox", { name: "テスト選手12" }));
  expect(teams).toHaveValue("12");
  expect(max).toBeDisabled();
  const submit = screen.getByRole("button", { name: "ランダムにチーム分け" });
  expect(submit).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: "テスト選手12" }));
  fireEvent.click(submit);
  const result = within(screen.getByRole("region", { name: "最新のチーム分け結果" }));
  const groups = result.getAllByRole("article");
  expect(groups).toHaveLength(12);
  for (const group of groups) {
    expect(within(group).getByText("1人")).toBeInTheDocument();
    expect(within(group).getAllByRole("listitem")).toHaveLength(1);
  }
  expect(result.getByRole("heading", { name: "チームL" })).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("第1回を記録しました。");
});

const copyPlayers = [
  { "player-id": "01", "public-name": "テスト選手A", "is-active": true },
  { "player-id": "02", "public-name": "テスト選手B", "is-active": true },
];

function stubClipboard(writeText: (value: string) => Promise<void>) {
  const old = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  return () => {
    if (old) Object.defineProperty(navigator, "clipboard", old);
    else Reflect.deleteProperty(navigator, "clipboard");
  };
}

it.each(["success", "failure"] as const)(
  "コピーの %s が遅れても、取り消し済みのチーム分けを通知しない",
  async (outcome) => {
    let complete!: () => void;
    const pending = new Promise<void>((resolve, reject) => {
      complete = outcome === "success" ? resolve : () => reject(new Error("低速の合成コピー失敗"));
    });
    const write = vi.fn(() => pending);
    const restore = stubClipboard(write);
    try {
      render(<TeamBuilder players={copyPlayers} />);
      fireEvent.click(screen.getByRole("button", { name: "表示中を全選択" }));
      fireEvent.click(screen.getByRole("button", { name: "ランダムにチーム分け" }));
      fireEvent.click(screen.getByRole("button", { name: "結果をコピー" }));
      const today = screen.getByText(/^本日：/).textContent?.match(/本日：(\d{4}-\d{2}-\d{2})/)?.[1];
      expect(write).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(
        `BEYRate ランダムチーム分け / ${today} / 第1回\n\nチームA（1人）\n`,
      ));
      expect(write).toHaveBeenCalledWith(expect.stringContaining("\n\nチームB（1人）\n"));
      fireEvent.click(screen.getByRole("button", { name: "直前の結果を取り消す" }));
      await act(async () => complete());
      expect(screen.getByRole("status")).toHaveTextContent("直前のチーム分けを取り消しました。");
      expect(screen.queryByRole("region", { name: "最新のチーム分け結果" })).not.toBeInTheDocument();
    } finally {
      restore();
    }
  },
);

it("現在のコピー結果はこれまでどおり成功と失敗を伝える", async () => {
  const restore = stubClipboard(vi.fn(async () => {}).mockRejectedValueOnce(new Error("合成エラー")));
  try {
    render(<TeamBuilder players={copyPlayers} />);
    fireEvent.click(screen.getByRole("button", { name: "表示中を全選択" }));
    fireEvent.click(screen.getByRole("button", { name: "ランダムにチーム分け" }));
    const copy = screen.getByRole("button", { name: "結果をコピー" });
    await act(async () => fireEvent.click(copy));
    expect(screen.getByRole("status")).toHaveTextContent("コピーできませんでした。");
    await act(async () => fireEvent.click(copy));
    expect(screen.getByRole("status")).toHaveTextContent("チーム分け結果をコピーしました。");
  } finally {
    restore();
  }
});

it("最後の取り消しと履歴消去で操作ボタンが消えるときだけ次の操作にフォーカスを戻す", () => {
  render(<TeamBuilder players={[
    { "player-id": "01", "public-name": "合成A", "is-active": true },
    { "player-id": "02", "public-name": "合成B", "is-active": true },
  ]} />);
  const generate = screen.getByRole("button", { name: "ランダムにチーム分け" });
  fireEvent.click(screen.getByRole("button", { name: "表示中を全選択" }));
  fireEvent.click(generate);
  fireEvent.click(generate);
  const undo = screen.getByRole("button", { name: "直前の結果を取り消す" });
  undo.focus();
  fireEvent.click(undo);
  expect(undo).toHaveFocus();
  fireEvent.click(undo);
  expect(generate).toHaveFocus();

  fireEvent.click(generate);
  fireEvent.click(screen.getByRole("button", { name: "選択解除" }));
  expect(generate).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "本日のチーム分け履歴（1回）" }));
  const clear = screen.getByRole("button", { name: "本日の履歴を消去" });
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    clear.focus();
    fireEvent.click(clear);
    expect(clear).toHaveFocus();
    fireEvent.click(clear);
    expect(screen.getByRole("textbox", { name: "選手を検索" })).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("本日の履歴を消去しました。");
  } finally {
    confirm.mockRestore();
  }
});
