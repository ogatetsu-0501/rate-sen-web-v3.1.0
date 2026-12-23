import { expect, it } from "vitest";
import { PRELIMINARY_ROUND } from "@shared/constants";
import type { MatchRecord } from "@shared/types";
import { workspaceTournament } from "@workspace/test/fixtures/workspaceTournament";
import { preparePreliminaryFinalization } from "../preparePreliminaryFinalization";

function fixture() {
  const ids = ["a", "b", "c"];
  const tournament = workspaceTournament({
    "tournament-id": "fixture", "tournament-name": "合成", "held-on": "2026-12-04",
    "participant-ids": ids, "preliminary-groups": { A: ids }, "preliminary-match-count": 2,
    "group-janken-orders": { B: ["other"] }, revision: 7,
  });
  const matches: MatchRecord[] = ids.map((id, index) => ({
    "match-id": "m" + index, "player-1-management-id": id, "player-2-management-id": ids[(index + 1) % ids.length],
    "player-1-score": 4, "player-2-score": 0, "round-name": PRELIMINARY_ROUND, "group-name": "A",
    "match-order": index + 1, "is-forfeit": false, status: "completed", "created-at": "", "updated-at": "",
  }));
  return { tournament, matches };
}

it("じゃんけん下書きの順で確定し、他グループと元の記録は変えない", () => {
  const { tournament, matches } = fixture();
  const drafts = { A: ["b", "a", "c"] };
  const originals = structuredClone({ tournament, matches, drafts });
  const result = preparePreliminaryFinalization(tournament, matches, drafts, "2026-12-04T10:00:00Z");
  expect(result).toEqual({ ...tournament, "group-janken-orders": { B: ["other"], A: ["b", "a", "c"] },
    "confirmed-preliminary-rankings": { A: ["b", "a", "c"] }, revision: 8,
    "updated-at": "2026-12-04T10:00:00Z", "preliminary-finalized-at": "2026-12-04T10:00:00Z" });
  expect({ tournament, matches, drafts }).toEqual(originals);
});

it("同率順が未入力なら元の確認エラーを返し、確定レコードは作らない", () => {
  const { tournament, matches } = fixture();
  expect(() => preparePreliminaryFinalization(tournament, matches, {}, "2026-12-04T10:00:00Z"))
    .toThrow("完全同率の選手について、じゃんけん後の順を入力してください。");
  expect(tournament.revision).toBe(7);
  expect(tournament["preliminary-finalized-at"]).toBe("");
});
