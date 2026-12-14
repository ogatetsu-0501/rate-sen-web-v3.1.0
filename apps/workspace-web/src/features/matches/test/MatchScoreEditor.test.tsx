import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MatchScoreEditor } from "../MatchScoreEditor";

it("得点と不戦を表示し、閲覧専用と保存中の無効条件を区別する", () => {
  const draft = { player1Score: 0, player2Score: 4, isForfeit: true,
    setPlayer1Score: vi.fn(), setPlayer2Score: vi.fn(), setIsForfeit: vi.fn() };
  const onSave = vi.fn();
  const props = { position: 2, matchCount: 3, contextLabel: "決勝",
    left: { shortName: "青", name: "a｜青" }, right: { shortName: "赤", name: "b｜赤" },
    draft, errorMessage: "合成エラー", onSave };
  const { rerender } = render(<MatchScoreEditor {...props} isEditable={false} isBusy={false} />);
  expect(screen.getByText("入力 2/3")).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("合成エラー");
  const leftZero = within(screen.getByLabelText("対戦者1のスコア")).getByRole("button", { name: "0" });
  const forfeit = screen.getByRole("checkbox");
  expect(leftZero).toHaveClass("score-button--selected");
  expect(leftZero).toBeDisabled();
  expect(forfeit).toBeChecked();
  expect(forfeit).toBeDisabled();
  expect(screen.getByRole("button", { name: "結果を保存して次へ" })).toBeDisabled();

  rerender(<MatchScoreEditor {...props} isEditable isBusy />);
  expect(leftZero).toBeEnabled();
  expect(forfeit).toBeEnabled();
  expect(screen.getByRole("button", { name: "保存中…" })).toBeDisabled();
  expect(onSave).not.toHaveBeenCalled();
  rerender(<MatchScoreEditor {...props} isEditable isBusy={false} />);
  fireEvent.click(screen.getByRole("button", { name: "結果を保存して次へ" }));
  expect(onSave).toHaveBeenCalledTimes(1);
});
