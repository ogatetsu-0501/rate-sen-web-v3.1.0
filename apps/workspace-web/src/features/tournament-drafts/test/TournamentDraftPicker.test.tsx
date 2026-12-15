import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TournamentDraftPicker } from "../TournamentDraftPicker";
import type { TournamentDraftSummary } from "../types";

const draft: TournamentDraftSummary = {
  id: "synthetic-draft", name: "合成大会", heldOn: "2026-01-03",
  savedAt: "2026-01-03 12:00", token: "synthetic-token",
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function listButton() {
  return screen.getByRole("button", { name: "一時保存した大会を表示" });
}

it("理由のない一覧取得失敗も案内し、再読込で正常な空の一覧を区別できる", async () => {
  const load = vi.fn<() => Promise<TournamentDraftSummary[]>>()
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce([]);
  render(<TournamentDraftPicker isBusy={false} onLoad={load} onRestore={vi.fn()} />);
  fireEvent.click(listButton());
  expect(await screen.findByRole("alert")).toHaveTextContent("一時保存を取得できませんでした。");
  expect(listButton()).toBeEnabled();

  fireEvent.click(listButton());
  expect(await screen.findByText("一時保存した大会はありません。")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(load).toHaveBeenCalledTimes(2);
});

it("取消では復元せず、復元に失敗しても一覧から確認してやり直せる", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
  let failRestore!: (error: Error) => void;
  const restore = vi.fn<(item: TournamentDraftSummary) => Promise<void>>()
    .mockImplementationOnce(() => new Promise<void>((_, reject) => { failRestore = reject; }))
    .mockResolvedValueOnce(undefined);
  render(<TournamentDraftPicker isBusy={false} onLoad={async () => [draft]} onRestore={restore} />);
  fireEvent.click(listButton());
  const card = await screen.findByRole("button", { name: /合成大会/ });

  fireEvent.click(card);
  expect(confirm).toHaveBeenLastCalledWith("「合成大会」の端末入力を一時保存で置き換えますか？");
  expect(restore).not.toHaveBeenCalled();

  fireEvent.click(card);
  expect(card).toBeDisabled();
  expect(listButton()).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("一時保存を復元しています。");
  await act(async () => failRestore(new Error()));
  expect(await screen.findByRole("alert")).toHaveTextContent("一時保存を復元できませんでした。");
  expect(card).toBeEnabled();

  await act(async () => fireEvent.click(card));
  expect(screen.queryByRole("button", { name: /合成大会/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(restore).toHaveBeenCalledTimes(2);
  expect(restore).toHaveBeenLastCalledWith(draft);
});

it.each([false, true])("復元で選択ボタンが消えた後のフォーカスを処理する (別の操作へ移動: %s)", async movedFocus => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  let finish!: () => void;
  const onRestore = () => new Promise<void>(resolve => { finish = resolve; });
  const onLoad = async () => [draft];
  const view = (isBusy: boolean) => (
    <>
      <TournamentDraftPicker isBusy={isBusy} onLoad={onLoad} onRestore={onRestore} />
      <button type="button">別の操作</button>
    </>
  );
  const { rerender } = render(view(false));
  fireEvent.click(listButton());
  const card = await screen.findByRole("button", { name: /合成大会/ });
  card.focus();
  expect(card).toHaveFocus();
  fireEvent.click(card);
  rerender(view(true));
  const other = screen.getByRole("button", { name: "別の操作" });
  if (movedFocus) other.focus();
  await act(async () => finish());
  expect(card).not.toBeInTheDocument();
  expect(listButton()).toBeDisabled();
  rerender(view(false));
  expect(movedFocus ? other : listButton()).toHaveFocus();
});
