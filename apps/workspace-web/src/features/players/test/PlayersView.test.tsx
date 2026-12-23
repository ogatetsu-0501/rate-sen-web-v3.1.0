import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PlayerRecord, RatingStateDocument } from "@shared/types";
import { PlayersView } from "../PlayersView";

// 画面の入力値が一時保存と公開の共通処理に渡されることを確認します。
describe("選手情報の保存・公開", () => {
  afterEach(cleanup);

  it.each([["一時保存", false], ["公開", true]] as const)("%sで現在の入力を渡す", async (label, shouldPublish) => {
    const onSaveDraft = vi.fn(async () => {});
    render(<PlayersView integrated players={[]} committedPlayers={[]} pendingCredentials={[]}
      dirtyPlayerIds={[]} protectedPlayerIds={new Set()} publishedRatingState={null}
      isBusy={false} onSaveDraft={onSaveDraft} onDeleteDraft={vi.fn(async () => {})}
      onApply={vi.fn(async () => {})} />);
    fireEvent.change(screen.getByRole("textbox", { name: "ユーザー名" }), { target: { value: "新規選手" } });
    fireEvent.click(screen.getByRole("button", { name: label }));
    await waitFor(() => expect(onSaveDraft).toHaveBeenCalledWith(
      expect.objectContaining({ "player-name": "新規選手" }), null, shouldPublish));
  });
});

it("欠席回数は表示せず公開中の最終参加日を表示する", async () => {
  const player: PlayerRecord = {
    "management-id": "0023", "player-name": "選手A", "is-anonymous": false,
    "is-active": true, "is-rating-participant": true, "login-id": "", "firebase-uid": "",
    "is-login-enabled": false, "created-at": "2026-10-01T00:00:00Z", "updated-at": "2026-12-04T00:00:00Z",
  };
  const rating: RatingStateDocument = {
    version: 1, "last-tournament-id": "t-1", "updated-at": "2026-12-04T00:00:00Z",
    players: { "0023": { rating: 1336.4, deviation: 74, volatility: 0.06,
      "last-participated-on": "2026-11-10" } },
  };
  render(<PlayersView integrated players={[player]} committedPlayers={[player]} pendingCredentials={[]}
    dirtyPlayerIds={[]} protectedPlayerIds={new Set(["0023"])} publishedRatingState={rating}
    isBusy={false} onSaveDraft={vi.fn(async () => {})} onDeleteDraft={vi.fn(async () => {})}
    onApply={vi.fn(async () => {})} />);
  fireEvent.click(screen.getByRole("button", { name: /選手A/ }));
  expect(await screen.findByText("2026/11/10")).toBeInTheDocument();
  expect(screen.queryByText("欠席回数")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "選手を削除" })).toBeDisabled();
  expect(screen.getByText(/過去大会への参加履歴があるため、この選手は削除できません/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "一時保存" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "公開" })).toBeInTheDocument();
  cleanup();
});

describe("選手を切り替えた後の古い保存・削除応答", () => {
  const players: PlayerRecord[] = ["0011", "0012"].map((id, index) => ({
    "management-id": id, "player-name": index ? "テスト選手B" : "テスト選手A", "is-anonymous": false,
    "is-active": true, "is-rating-participant": true, "login-id": "", "firebase-uid": "",
    "is-login-enabled": false, "created-at": "2026-12-04T00:00:00Z", "updated-at": "2026-12-04T00:00:00Z",
  }));

  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it("別の選手の保存結果が届いても、入力中の選手の確定値が同じなら編集を維持する", async () => {
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const onSaveDraft = vi.fn((_record: PlayerRecord) => pending);
    const props = {
      committedPlayers: players, pendingCredentials: [], dirtyPlayerIds: [],
      protectedPlayerIds: new Set<string>(), publishedRatingState: null,
      onSaveDraft, onDeleteDraft: vi.fn(async () => {}), onApply: vi.fn(async () => {}),
    };
    const view = (records: PlayerRecord[], isBusy: boolean) => (
      <PlayersView {...props} integrated players={records} isBusy={isBusy} />
    );
    const { rerender } = render(view(players, false));
    const name = screen.getByRole("textbox", { name: "ユーザー名" });
    fireEvent.click(screen.getByRole("button", { name: /テスト選手A/ }));
    fireEvent.change(name, { target: { value: "Aの保存名" } });
    fireEvent.click(screen.getByRole("button", { name: "一時保存" }));
    expect(onSaveDraft).toHaveBeenCalledOnce();
    rerender(view(players, true));
    fireEvent.click(screen.getByRole("button", { name: /テスト選手B/ }));
    fireEvent.change(name, { target: { value: "Bの編集中の名前" } });
    const [savedA] = onSaveDraft.mock.calls[0];
    // 一覧を受け取ると、表示中の選手は値が同じでも別オブジェクトになる場合があります。
    rerender(view([savedA, { ...players[1] }], true));
    await act(async () => finish());
    rerender(view([savedA, { ...players[1] }], false));
    expect(name).toHaveValue("Bの編集中の名前");
    expect(screen.getByRole("button", { name: /Aの保存名/ })).toBeInTheDocument();

    const updatedB = { ...players[1], "player-name": "Bの確定名", "updated-at": "2026-12-05T00:00:00Z" };
    rerender(view([savedA, updatedB], false));
    expect(name).toHaveValue("Bの確定名");
  });

  it.each(["一時保存", "削除"] as const)("%sの途中に選んだ別の選手を表示し続ける", async operation => {
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const onSaveDraft = vi.fn(() => pending);
    const onDeleteDraft = vi.fn(() => pending);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<PlayersView players={players} committedPlayers={players} pendingCredentials={[]}
      dirtyPlayerIds={[]} protectedPlayerIds={new Set()} publishedRatingState={null}
      integrated={operation === "一時保存"} isBusy={false} onSaveDraft={onSaveDraft} onDeleteDraft={onDeleteDraft}
      onApply={vi.fn(async () => {})} />);
    fireEvent.click(screen.getByRole("button", { name: /テスト選手A/ }));
    fireEvent.click(screen.getByRole("button", { name: operation === "削除" ? "選手を削除" : operation }));
    expect(operation === "削除" ? onDeleteDraft : onSaveDraft).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: /テスト選手B/ }));
    await act(async () => { finish(); });
    expect(screen.getByRole("textbox", { name: "ユーザー名" })).toHaveValue("テスト選手B");
  });
});

describe("選手操作が理由を返さずに失敗した場合", () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it.each([
    ["一時保存", "下書きを保存できませんでした。"],
    ["選手を削除", "選手を削除できませんでした。"],
  ] as const)("%sの失敗を表示し、選手と編集内容を保つ", async (operation, fallback) => {
    const player: PlayerRecord = {
      "management-id": "0011", "player-name": "テスト選手", "is-anonymous": false,
      "is-active": true, "is-rating-participant": true, "login-id": "", "firebase-uid": "",
      "is-login-enabled": false, "created-at": "2026-12-04T00:00:00Z", "updated-at": "2026-12-04T00:00:00Z",
    };
    const action = vi.fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("　 ")).mockResolvedValueOnce(undefined);
    const isDeleting = operation === "選手を削除";
    const unused = vi.fn(async () => {});
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<PlayersView players={[player]} committedPlayers={[player]} pendingCredentials={[]}
      dirtyPlayerIds={[]} protectedPlayerIds={new Set()} publishedRatingState={null}
      integrated={!isDeleting} isBusy={false} onSaveDraft={isDeleting ? unused : action}
      onDeleteDraft={isDeleting ? action : unused} onApply={unused} />);
    fireEvent.click(screen.getByRole("button", { name: /テスト選手/ }));
    const input = screen.getByRole("textbox", { name: "ユーザー名" });
    fireEvent.change(input, { target: { value: "編集中の選手名" } });
    const button = screen.getByRole("button", { name: operation });
    fireEvent.click(button);
    expect(await screen.findByRole("alert")).toHaveTextContent(fallback);
    expect(input).toHaveValue("編集中の選手名");
    expect(action).toHaveBeenCalledOnce();

    await act(async () => { fireEvent.click(button); });
    expect(action).toHaveBeenCalledTimes(2);
    expect(unused).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

it("空白の名前を保存せず、送信ボタンの明示がなければ公開しない", async () => {
  const onSaveDraft = vi.fn(async () => {});
  render(<PlayersView integrated players={[]} committedPlayers={[]} pendingCredentials={[]}
    dirtyPlayerIds={[]} protectedPlayerIds={new Set()} publishedRatingState={null}
    isBusy={false} onSaveDraft={onSaveDraft} onDeleteDraft={vi.fn(async () => {})}
    onApply={vi.fn(async () => {})} />);
  const name = screen.getByRole("textbox", { name: "ユーザー名" });
  const form = name.closest("form")!;
  fireEvent.change(name, { target: { value: "　 " } });
  await act(async () => fireEvent.submit(form));
  expect(screen.getByRole("alert")).toHaveTextContent("ユーザー名を入力してください。");
  expect(onSaveDraft).not.toHaveBeenCalled();

  fireEvent.change(name, { target: { value: "合成選手" } });
  await act(async () => fireEvent.submit(form));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(onSaveDraft).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ "player-name": "合成選手" }), null, false);
});


it("同じ選手の入力エラーは維持し、別選手に切り替えたら表示しない", async () => {
  const players: PlayerRecord[] = ["合成選手A", "合成選手B"].map((name, index) => ({
    "management-id": "000" + (index + 1), "player-name": name, "is-anonymous": false,
    "is-active": true, "is-rating-participant": true, "login-id": "", "firebase-uid": "",
    "is-login-enabled": false, "created-at": "2026-12-04T00:00:00Z", "updated-at": "2026-12-04T00:00:00Z",
  }));
  const onSaveDraft = vi.fn(async () => {});
  render(<PlayersView integrated players={players} committedPlayers={players} pendingCredentials={[]}
    dirtyPlayerIds={[]} protectedPlayerIds={new Set()} publishedRatingState={null}
    isBusy={false} onSaveDraft={onSaveDraft} onDeleteDraft={vi.fn(async () => {})}
    onApply={vi.fn(async () => {})} />);
  const a = screen.getByRole("button", { name: /合成選手A/ });
  fireEvent.click(a);
  const name = screen.getByRole("textbox", { name: "ユーザー名" });
  fireEvent.change(name, { target: { value: "　 " } });
  await act(async () => fireEvent.submit(name.closest("form")!));
  expect(screen.getByRole("alert")).toHaveTextContent("ユーザー名を入力してください。");
  fireEvent.click(a);
  expect(screen.getByRole("alert")).toHaveTextContent("ユーザー名を入力してください。");
  fireEvent.click(screen.getByRole("button", { name: /合成選手B/ }));
  expect(name).toHaveValue("合成選手B");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(onSaveDraft).not.toHaveBeenCalled();
  cleanup();
});

it("確定済み未参加選手だけ削除を押せる。削除済みIDの採番を再利用しない", async () => {
  const player: PlayerRecord = {
    "management-id": "0002", "player-name": "削除候補", "is-anonymous": false,
    "is-active": true, "is-rating-participant": true, "login-id": "", "firebase-uid": "",
    "is-login-enabled": true, "created-at": "2026-12-23T00:00:00Z", "updated-at": "2026-12-23T00:00:00Z",
  };
  const onDelete = vi.fn(async () => {});
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<PlayersView integrated players={[player]} committedPlayers={[player]} playerIdFloor={6}
    pendingCredentials={[]} dirtyPlayerIds={[]} protectedPlayerIds={new Set()} publishedRatingState={null}
    isBusy={false} onSaveDraft={vi.fn(async () => {})} onDeleteDraft={onDelete} onApply={vi.fn(async () => {})} />);
  expect(screen.getByRole("textbox", { name: "識別ID" })).toHaveValue("0007");
  fireEvent.click(screen.getByRole("button", { name: /削除候補/ }));
  const button = screen.getByRole("button", { name: "選手を削除" });
  expect(button).toBeEnabled();
  fireEvent.click(button);
  expect(confirm).toHaveBeenCalled();
  await waitFor(() => expect(onDelete).toHaveBeenCalledWith("0002"));
  cleanup();
  confirm.mockRestore();
});
