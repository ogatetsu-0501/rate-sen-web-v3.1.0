import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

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
    fireEvent.click(screen.getByRole("button", { name: label, exact: true }));
    await waitFor(() => expect(onSaveDraft).toHaveBeenCalledWith(
      expect.objectContaining({ "player-name": "新規選手" }), null, shouldPublish));
  });
});
