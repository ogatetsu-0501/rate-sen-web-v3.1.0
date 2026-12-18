import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { PRELIMINARY_ROUND } from "@shared/constants";
import type { MatchRecord } from "@shared/types";
import { useMatchEntryScoreDraft } from "../useMatchEntryScoreDraft";

function fixtureMatch(): MatchRecord {
  return {
    "match-id": "fixture", "player-1-management-id": "a", "player-2-management-id": "b",
    "player-1-score": null, "player-2-score": null,
    "round-name": PRELIMINARY_ROUND, "group-name": "A", "match-order": 1,
    "is-forfeit": false, status: "pending", "created-at": "", "updated-at": "",
  };
}

it("同じ試合・保存結果なら0と不戦入力を保ち、対戦者が変わったら破棄する", () => {
  const match = fixtureMatch();
  const { result, rerender } = renderHook(({ match }) => useMatchEntryScoreDraft(match), { initialProps: { match } });
  expect(result.current).toMatchObject({ player1Score: null, player2Score: null, isForfeit: false });
  act(() => {
    result.current.setPlayer1Score(0);
    result.current.setPlayer2Score(4);
    result.current.setIsForfeit(true);
  });
  rerender({ match: { ...match, "updated-at": "fixture-edited-time" } });
  expect(result.current).toMatchObject({ player1Score: 0, player2Score: 4, isForfeit: true });
  rerender({ match: { ...match, "player-2-management-id": "c" } });
  expect(result.current).toMatchObject({ player1Score: null, player2Score: null, isForfeit: false });
});

it("保存結果が届いたら0点を復元し、試合が無くなったら入力を空にする", () => {
  const match = fixtureMatch();
  const { result, rerender } = renderHook<ReturnType<typeof useMatchEntryScoreDraft>, { match: MatchRecord | null }>(
    ({ match }) => useMatchEntryScoreDraft(match),
    { initialProps: { match } },
  );
  act(() => result.current.setPlayer1Score(2));
  rerender({ match: { ...match, "player-1-score": 0, "player-2-score": 4, "is-forfeit": true, status: "completed" } });
  expect(result.current).toMatchObject({ player1Score: 0, player2Score: 4, isForfeit: true });
  rerender({ match: null });
  expect(result.current).toMatchObject({ player1Score: null, player2Score: null, isForfeit: false });
});
