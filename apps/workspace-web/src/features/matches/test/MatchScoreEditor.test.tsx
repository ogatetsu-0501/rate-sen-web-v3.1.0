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

it("対戦者ごとに未入力と0点を区別し、選択変更後も押下状態が一つだけになる", () => {
  const draft = { player1Score: null, player2Score: 4, isForfeit: false,
    setPlayer1Score: vi.fn(), setPlayer2Score: vi.fn(), setIsForfeit: vi.fn() };
  const props = { position: 1, matchCount: 1, contextLabel: "決勝", isEditable: true, isBusy: false,
    left: { shortName: "青", name: "a｜青" }, right: { shortName: "赤", name: "b｜赤" },
    draft, errorMessage: "", onSave: vi.fn() };
  const { rerender } = render(<MatchScoreEditor {...props} />);
  const left = within(screen.getByRole("group", { name: "対戦者1のスコア" }));
  const right = within(screen.getByRole("group", { name: "対戦者2のスコア" }));
  expect(left.queryAllByRole("button", { pressed: true })).toHaveLength(0);
  fireEvent.click(left.getByRole("button", { name: "0", pressed: false }));
  expect(draft.setPlayer1Score).toHaveBeenCalledWith(0);
  expect(draft.setPlayer2Score).not.toHaveBeenCalled();
  rerender(<MatchScoreEditor {...props} draft={{ ...draft, player1Score: 0 }} />);
  expect(left.getByRole("button", { pressed: true })).toHaveTextContent(/^0$/);
  rerender(<MatchScoreEditor {...props} draft={{ ...draft, player1Score: 2 }} isEditable={false} />);
  expect(left.getByRole("button", { pressed: true })).toHaveTextContent(/^2$/);
  expect(left.getByRole("button", { name: "0", pressed: false })).toBeDisabled();
  expect(right.getByRole("button", { pressed: true })).toHaveTextContent(/^4$/);
});
