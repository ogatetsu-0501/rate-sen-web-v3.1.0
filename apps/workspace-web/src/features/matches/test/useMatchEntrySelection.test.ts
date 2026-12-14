import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import type { MatchRecord } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { workspaceTournament } from "@workspace/test/fixtures/workspaceTournament";
import { useMatchEntrySelection } from "../useMatchEntrySelection";

const tournament = workspaceTournament({
  "tournament-id": "fixture", "tournament-name": "合成大会", "held-on": "2026-12-01", "participant-ids": ["a", "b"],
});

function match(id: string, order: number, status: MatchRecord["status"] = "pending"): MatchRecord {
  return {
    "match-id": id, "player-1-management-id": "a", "player-2-management-id": "b",
    "player-1-score": null, "player-2-score": null, "round-name": "決勝",
    "group-name": "", "match-order": order, "is-forfeit": false, status, "created-at": "", "updated-at": "",
  };
}

it("保存処理を待つだけでは移動せず、完了が一覧に反映されてから次の未入力に進む", () => {
  const next = match("next", 3);
  const saved = match("saved", 1);
  const done = match("completed", 2, "completed");
  const first = { tournament, matches: [next, saved, done] };
  const { result, rerender } = renderHook(({ bundle }: { bundle: TournamentBundle }) => useMatchEntrySelection(bundle),
    { initialProps: { bundle: first } });
  expect(result.current.currentMatchId).toBe("saved");
  act(() => result.current.setAdvanceAfterMatchId("saved"));
  expect(result.current.currentMatchId).toBe("saved");
  rerender({ bundle: { tournament, matches: [next, { ...saved, status: "completed" }, done] } });
  expect(result.current.currentMatchId).toBe("next");
});

it("待機中に手動で別のカードを選んだら、前の保存の反映で選び直さない", () => {
  const first = match("first", 1), second = match("second", 2), third = match("third", 3);
  const { result, rerender } = renderHook(({ bundle }: { bundle: TournamentBundle }) => useMatchEntrySelection(bundle),
    { initialProps: { bundle: { tournament, matches: [first, second, third] } } });
  act(() => result.current.setAdvanceAfterMatchId("first"));
  act(() => result.current.selectMatch("third"));
  rerender({ bundle: { tournament, matches: [{ ...first, status: "completed" }, second, third] } });
  expect(result.current.currentMatchId).toBe("third");
});
