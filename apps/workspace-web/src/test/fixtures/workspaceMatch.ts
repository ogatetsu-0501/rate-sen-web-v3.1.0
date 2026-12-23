import { PRELIMINARY_ROUND } from "@shared/constants";
import type { MatchRecord } from "@shared/types";

/** 合成の予選カード。決勝・棄権・保存済みの条件は各テストで明示する。 */
export function workspaceMatch(overrides: Partial<MatchRecord> = {}): MatchRecord {
  return {
    "match-id": "match-1",
    "player-1-management-id": "player-a",
    "player-2-management-id": "player-b",
    "player-1-score": null,
    "player-2-score": null,
    "round-name": PRELIMINARY_ROUND,
    "group-name": "A",
    "is-forfeit": false,
    "match-order": 1,
    status: "pending",
    "created-at": "",
    "updated-at": "",
    ...overrides,
  };
}
