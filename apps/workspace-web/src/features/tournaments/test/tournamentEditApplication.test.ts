import { describe, expect, it } from "vitest";
import type { TournamentRecord } from "@shared/types";
import { createPreliminaryMatches } from "../tournamentEditingModel";
import { buildEditedTournamentBundle, tournamentStructureChanged } from "../tournamentEditApplication";
import type { TournamentUpdateInput } from "../types";

const stamp = "2026-12-08T04:00:00Z";
const update: TournamentUpdateInput = {
  "tournament-id": "example", "tournament-name": "変更後", "held-on": "2026-12-08",
  "participant-ids": ["p1", "p2", "p3"],
  "tournament-format": "league-only", "tournament-seed-player-ids": [],
  "preliminary-league-count": 1, "preliminary-match-count": 2,
  "preliminary-match-counts-by-league-size": {}, "preliminary-groups": { A: ["p1", "p2", "p3"] },
  "grants-next-placement-rating-protection": false, "finals-advance-mode": "standard",
  "finals-advance-counts": undefined, "finals-third-place-match": true,
  "collect-bey-data": true, "placement-player-ids": ["p1", "p2", "p3"],
};
const base: TournamentRecord = {
  ...update, "tournament-name": "変更前", "finals-third-place-match": undefined,
  "group-janken-orders": {}, "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": stamp,
  "bey-entries": { p1: [{ parts: ["part1"] }], p3: [{ parts: ["part2"] }] },
  "finalized-at": stamp, "created-at": stamp, "updated-at": stamp, revision: 1,
};

describe("大会変更の確認と適用で構成変更の判定を揃える", () => {
  it("名称変更と同じ参加者の並べ替えは結果を残す", () => {
    const edit = { ...update, "participant-ids": ["p3", "p1", "p2"] };
    const matches = createPreliminaryMatches(base, stamp);
    const changed = tournamentStructureChanged(base, edit);
    expect(changed).toBe(false);
    const result = buildEditedTournamentBundle({ tournament: base, matches }, edit, stamp, changed);
    expect(result.matches).toBe(matches);
    expect(result.tournament["finalized-at"]).toBe(stamp);
    expect(result.tournament["tournament-name"]).toBe("変更後");
    expect(result.tournament.revision).toBe(2);
  });

  it("参加者変更は対戦結果を再生成し、継続参加者のベイだけを残す", () => {
    const edit = {
      ...update, "participant-ids": ["p1", "p2", "p4"], "preliminary-groups": { A: ["p1", "p2", "p4"] },
    };
    const changed = tournamentStructureChanged(base, edit);
    expect(changed).toBe(true);
    const originalMatches = createPreliminaryMatches(base, stamp);
    const result = buildEditedTournamentBundle({ tournament: base, matches: originalMatches }, edit, stamp, changed);
    expect(result.tournament["finalized-at"]).toBe("");
    expect(result.tournament["preliminary-finalized-at"]).toBe("");
    expect(result.tournament["placement-player-ids"]).toEqual([]);
    expect(result.tournament["bey-entries"]).toEqual({ p1: [{ parts: ["part1"] }] });
    expect(result.matches).toHaveLength(3);
    expect(result.matches.some(match => [match["player-1-management-id"], match["player-2-management-id"]].includes("p4"))).toBe(true);
    expect(base["bey-entries"].p3).toBeDefined();
  });
});
