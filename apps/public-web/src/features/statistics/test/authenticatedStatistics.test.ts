import { describe, expect, it } from "vitest";
import type { PartsData } from "@shared/types";
import type { DecryptedTournamentData } from "@public/lib/privateTournamentData";
import {
  buildFeatureOptions,
  buildStatisticsPerspectiveMatches,
  filterMatchesByFeature,
  filterPeerMatches,
  resolveRatingRange,
  summarizeComparisonMatches,
} from "../authenticatedStatistics";

const parts: PartsData = {
  version: 1,
  "updated-at": "",
  categories: [
    { "type-id": "Bl", name: "ブレード", "sort-order": 1, enabled: true },
    { "type-id": "Ra", name: "ラチェット", "sort-order": 2, enabled: true },
    { "type-id": "Bi", name: "ビット", "sort-order": 3, enabled: true },
  ],
  parts: [
    { "part-id": "b1", name: "Blade A", "type-id": "Bl", "part-name-id": "1", enabled: true },
    { "part-id": "r1", name: "R1", "type-id": "Ra", "part-name-id": "1", enabled: true },
    { "part-id": "t1", name: "Bit A", "type-id": "Bi", "part-name-id": "1", enabled: true },
  ],
};

const tournament: DecryptedTournamentData = {
  index: {
    "tournament-id": "t1",
    "tournament-name": "Test",
    "held-on": "2026-10-01",
    month: "2026-10",
    "participant-ids": ["p1", "p2"],
    "top-four": [],
  },
  publicData: {
    "tournament-name": "Test",
    "held-on": "2026-10-01",
    "participant-ids": ["p1", "p2"],
    "preliminary-league-count": 1,
    "preliminary-match-count": 1,
    "finals-advance-mode": "standard",
    "preliminary-groups": {},
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": "",
    "placement-player-ids": ["p1", "p2"],
    matches: [{
      "match-id": "m1",
      "player-1-id": "p1",
      "player-2-id": "p2",
      phase: "qualifying",
      group: "A",
      round: "予選総当たり",
      "match-order": 1,
      "is-forfeit": false,
    }],
    ratings: [
      { "player-id": "p1", rating: 1610, "rating-change": 10 },
      { "player-id": "p2", rating: 1490, "rating-change": -10 },
    ],
    "finalized-at": "",
    "created-at": "",
    "updated-at": "",
    revision: 1,
  },
  privateData: {
    results: { m1: [4, 2] },
    "bey-entries": {
      p1: [{ parts: ["b1", "r1", "t1"] }],
      p2: [{ parts: ["b1", "r1", "t1"] }],
    },
  },
};

describe("authenticatedStatistics", () => {
  it("1試合を両選手の視点へ展開し大会開始時レートで帯域を絞る", () => {
    const matches = buildStatisticsPerspectiveMatches([tournament]);
    expect(matches).toHaveLength(2);
    expect(matches.find((row) => row.actorId === "p1")?.actorStartRating).toBe(1600);
    expect(matches.find((row) => row.actorId === "p2")?.actorStartRating).toBe(1500);

    const range = resolveRatingRange("plus-minus-100", 1600, null, null);
    const peers = filterPeerMatches(matches, "p1", range);
    expect(peers.map((row) => row.actorId)).toEqual(["p2"]);
    expect(summarizeComparisonMatches(peers).winRate).toBe(0);
  });

  it("登録デッキに含む完成カスタムを同じキーで比較できる", () => {
    const matches = buildStatisticsPerspectiveMatches([tournament]);
    const ownMatches = matches.filter((row) => row.actorId === "p1");
    const options = buildFeatureOptions(ownMatches, parts, "blade-ratchet-bit");

    expect(options).toHaveLength(1);
    expect(options[0].name).toBe("Blade A / R1 / Bit A");
    expect(filterMatchesByFeature(matches, parts, "blade-ratchet-bit", options[0].key)).toHaveLength(2);
  });
});
