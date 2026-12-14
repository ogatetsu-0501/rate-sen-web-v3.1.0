import type { MatchRecord } from "@shared/types";
import { PRELIMINARY_ROUND } from "@shared/constants";
import { expect, it } from "vitest";
import { prepareMatchScoreSubmission } from "../matchEntryScoreSubmission";

const source: MatchRecord = Object.freeze({
  "match-id": "synthetic-match",
  "match-order": 1,
  "created-at": "2026-12-01T00:00:00.000Z",
  "player-1-management-id": "left",
  "player-2-management-id": "right",
  "player-1-score": null,
  "player-2-score": null,
  "round-name": PRELIMINARY_ROUND,
  "group-name": "A",
  "is-forfeit": false,
  status: "pending",
  "updated-at": "2026-12-01T00:01:00.000Z",
});
const updatedAt = "2026-12-01T00:02:00.000Z";

it("予選の試合ID・枠を保って入力だけを確定用に変換する", () => {
  const updated = prepareMatchScoreSubmission(source, { player1Score: 4, player2Score: 0, isForfeit: true }, updatedAt);
  expect(updated).toEqual({
    ...source, "player-1-score": 4, "player-2-score": 0, "is-forfeit": true,
    status: "completed", "updated-at": updatedAt,
  });
  expect(updated).not.toBe(source);
  expect(source.status).toBe("pending");
});

it.each([
  [null, 1, "両選手のスコア"],
  [0.5, 0, "整数"],
  [-1, 0, "スコアは0〜"],
  [1, 1, "同点"],
] as const)("不正な入力 %s:%s を保存用に変換しない", (player1Score, player2Score, message) => {
  for (const isForfeit of [false, true]) {
    expect(() => prepareMatchScoreSubmission(source, { player1Score, player2Score, isForfeit }, updatedAt)).toThrow(message);
    expect(source["is-forfeit"]).toBe(false);
    expect(source.status).toBe("pending");
  }
});
