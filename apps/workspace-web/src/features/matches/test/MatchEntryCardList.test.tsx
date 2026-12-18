import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PRELIMINARY_ROUND } from "@shared/constants";
import type { MatchRecord } from "@shared/types";
import { MatchEntryCardList } from "../MatchEntryCardList";

it("入力順と選択表示を保ち、予選の対戦順だけを表示する", () => {
  const preliminary: MatchRecord = {
    "match-id": "p", "player-1-management-id": "a", "player-2-management-id": "b",
    "player-1-score": 4, "player-2-score": 0, "round-name": PRELIMINARY_ROUND,
    "group-name": "A", "match-order": 8, "is-forfeit": false, status: "completed", "created-at": "", "updated-at": "",
  };
  const final: MatchRecord = { ...preliminary, "match-id": "f", "round-name": "決勝", "group-name": "", status: "pending" };
  const select = vi.fn();
  const props = { matches: [preliminary, final], leagueCount: 2 as const, nameForPlayer: (id: string) => id === "a" ? "アルファ" : id, onSelectMatch: select };
  const { rerender } = render(<MatchEntryCardList {...props} selectedMatchId="f" />);
  const [first, second] = screen.getAllByRole("button");
  expect(first).toHaveAccessibleName(/^1\s*グレードリーグ\s*アルファ\s*vs\s*b\s*対戦順 #8\s*入力済み$/);
  expect(second).toHaveAccessibleName(/^2\s*決勝\s*アルファ\s*vs\s*b\s*未入力$/);
  expect(second).not.toHaveTextContent("対戦順");
  expect(second).toHaveClass("match-row--selected");
  expect(first).not.toHaveClass("match-row--selected");
  fireEvent.click(first);
  expect(select).toHaveBeenCalledTimes(1);
  expect(select).toHaveBeenCalledWith("p");
  rerender(<MatchEntryCardList {...props} selectedMatchId="p" />);
  expect(first).toHaveClass("match-row--selected");
  expect(second).not.toHaveClass("match-row--selected");
});
