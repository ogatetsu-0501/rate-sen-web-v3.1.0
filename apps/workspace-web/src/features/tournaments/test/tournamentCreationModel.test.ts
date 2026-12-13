import { describe, expect, it } from "vitest";
import { buildTournamentCreationRecord } from "../tournamentCreationModel";
import { createPreliminaryMatches } from "../tournamentEditingModel";

const input: Parameters<typeof buildTournamentCreationRecord>[0] = {
  name: " テスト大会 ", heldOn: "2026-12-08", participantIds: ["01", "02"],
  groupAssignments: { A: ["02", "01"] },
  tournamentFormat: "league-and-tournament", leagueCount: 1, matchCount: 1,
  matchCountsByLeagueSize: {}, finalsMode: "balanced", finalsCounts: {},
  finalsThirdPlaceMatch: true, collectBeyData: false, grantsNextPlacementRatingProtection: true,
  ratingStates: {
    "01": { rating: 1600, deviation: 100, volatility: 0.06 },
    "02": { rating: 1500, deviation: 100, volatility: 0.06 },
  },
  previousTournaments: [], timestamp: "2026-12-08T00:00:00.000Z",
};

describe("大会作成データ", () => {
  it("確定した予選の配置と設定を維持する", () => {
    const tournament = buildTournamentCreationRecord(input);
    expect(tournament).toMatchObject({
      "tournament-name": "テスト大会", "preliminary-groups": { A: ["02", "01"] },
      "preliminary-match-count": 1, "finals-advance-mode": "standard",
      "collect-bey-data": false, "grants-next-placement-rating-protection": true,
      "created-at": input.timestamp, "updated-at": input.timestamp, revision: 1,
    });
  });

  it("トーナメントのみの場合は予選を作らずシードだけを持つ", () => {
    const tournament = buildTournamentCreationRecord({ ...input, tournamentFormat: "tournament-only" });
    expect(tournament["preliminary-groups"]).toEqual({});
    expect(tournament["preliminary-match-count"]).toBe(0);
    expect(tournament["tournament-seed-player-ids"]).toHaveLength(2);
    expect(new Set(tournament["tournament-seed-player-ids"])).toEqual(new Set(input.participantIds));
    expect(createPreliminaryMatches(tournament, input.timestamp)).toEqual([]);
  });
});

it.each([["01", ""], ["01", "01"], ["01", "別の選手"]])("作成時に不完全な枠 %j は参加者だけで自動配置し直す", (...slots) => {
  const tournament = buildTournamentCreationRecord({ ...input, groupAssignments: { A: slots } });
  const ordered = tournament["preliminary-groups"].A ?? [];
  expect(ordered).toHaveLength(input.participantIds.length);
  expect(new Set(ordered)).toEqual(new Set(input.participantIds));
});
