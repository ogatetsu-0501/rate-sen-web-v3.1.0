import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PlayersView } from "../PlayersView";
import type { PlayerRecord, RatingStateDocument } from "@shared/types";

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
    fireEvent.click(screen.getByRole("button", { name: label, exact: true }));
    await waitFor(() => expect(onSaveDraft).toHaveBeenCalledWith(
      expect.objectContaining({ "player-name": "新規選手" }), null, shouldPublish));
  });
});

it("旧欠席回数は表示せず公開中の最終参加日を表示する", async () => {
  const player: PlayerRecord = {
    "management-id": "0023", "player-name": "選手A", "is-anonymous": false,
    "is-active": true, "is-rating-participant": true, "login-id": "", "firebase-uid": "",
    "is-login-enabled": false, "created-at": "2026-10-01T00:00:00Z", "updated-at": "2026-12-04T00:00:00Z",
  };
  const rating: RatingStateDocument = {
    version: 1, "last-tournament-id": "t-1", "updated-at": "2026-12-04T00:00:00Z",
    players: { "0023": { rating: 1336.4, deviation: 74, volatility: 0.06,
      "absence-count": 5, "last-participated-on": "2026-11-10" } },
  };
  render(<PlayersView integrated players={[player]} committedPlayers={[player]} pendingCredentials={[]}
    dirtyPlayerIds={[]} protectedPlayerIds={new Set(["0023"])} publishedRatingState={rating}
    isBusy={false} onSaveDraft={vi.fn(async () => {})} onDeleteDraft={vi.fn(async () => {})}
    onApply={vi.fn(async () => {})} />);
  fireEvent.click(screen.getByRole("button", { name: /選手A/ }));
  expect(await screen.findByText("2026/11/10")).toBeInTheDocument();
  expect(screen.queryByText("欠席回数")).not.toBeInTheDocument();
  expect(screen.queryByText(/過去大会への参加履歴があるため削除できません/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "一時保存", exact: true })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "公開", exact: true })).toBeInTheDocument();
  cleanup();
});
