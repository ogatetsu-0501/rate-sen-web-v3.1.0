import { PRELIMINARY_ROUND } from "@shared/constants";
import { describe, expect, it } from "vitest";
import type { LoadedPersonalData } from "../types";
import {
  buildOwnPartUsage,
  buildPersonalMatchRows,
  buildPersonalOverview,
  buildPersonalRatingHistory,
  findPersonalStanding,
  summarizePersonalMatches,
} from "../personalStats";

const personalData: LoadedPersonalData = {
  playerId: "player-a",
  tournaments: [
    {
      index: {
        "tournament-id": "t-2",
        "tournament-name": "大会2",
        "held-on": "2026-10-02",
        month: "2026-10",
        "participant-ids": ["player-a", "player-b"],
        "top-four": ["player-a", "player-b"],
      },
      publicData: {
        "tournament-name": "大会2",
        "held-on": "2026-10-02",
        "participant-ids": ["player-a", "player-b"],
        "preliminary-league-count": 1,
        "preliminary-match-count": 1,
        "finals-advance-mode": "standard",
        "preliminary-groups": { A: ["player-a", "player-b"] },
        "group-janken-orders": {},
        "confirmed-preliminary-rankings": { A: ["player-a", "player-b"] },
        "preliminary-finalized-at": "2026-10-02T00:00:00.000Z",
        "placement-player-ids": ["player-a", "player-b"],
        matches: [
          {
            "match-id": "m-2q",
            "player-1-id": "player-a",
            "player-2-id": "player-b",
            phase: "qualifying",
            group: "A",
            round: PRELIMINARY_ROUND,
            "match-order": 1,
            "is-forfeit": false,
          },
          {
            "match-id": "m-2f",
            "player-1-id": "player-b",
            "player-2-id": "player-a",
            phase: "final",
            group: "",
            round: "決勝",
            "match-order": 2,
            "is-forfeit": false,
          },
        ],
        ratings: [
          { "player-id": "player-a", rating: 1540, "rating-change": 20 },
        ],
        "finalized-at": "2026-10-02T00:00:00.000Z",
        "created-at": "2026-10-02T00:00:00.000Z",
        "updated-at": "2026-10-02T00:00:00.000Z",
        revision: 1,
      },
      privateData: {
        results: {
          "m-2q": [4, 2],
          "m-2f": [4, 3],
        },
        "bey-entries": {
          "player-a": [
            { parts: ["blade-a", "ratchet-a", "bit-a"] },
            { parts: ["blade-b", "ratchet-b", "bit-b"] },
          ],
          "player-b": [
            { parts: ["opponent-only", "ratchet-z", "bit-z"] },
          ],
        },
      },
    },
    {
      index: {
        "tournament-id": "t-1",
        "tournament-name": "大会1",
        "held-on": "2026-09-01",
        month: "2026-09",
        "participant-ids": ["player-a", "player-c"],
        "top-four": ["player-c", "player-a"],
      },
      publicData: {
        "tournament-name": "大会1",
        "held-on": "2026-09-01",
        "participant-ids": ["player-a", "player-c"],
        "preliminary-league-count": 1,
        "preliminary-match-count": 1,
        "finals-advance-mode": "standard",
        "preliminary-groups": { A: ["player-a", "player-c"] },
        "group-janken-orders": {},
        "confirmed-preliminary-rankings": { A: ["player-c", "player-a"] },
        "preliminary-finalized-at": "2026-09-01T00:00:00.000Z",
        "placement-player-ids": ["player-c", "player-a"],
        matches: [
          {
            "match-id": "m-1",
            "player-1-id": "player-a",
            "player-2-id": "player-c",
            phase: "qualifying",
            group: "A",
            round: PRELIMINARY_ROUND,
            "match-order": 1,
            "is-forfeit": false,
          },
        ],
        ratings: [
          { "player-id": "player-a", rating: 1520, "rating-change": 20 },
        ],
        "finalized-at": "2026-09-01T00:00:00.000Z",
        "created-at": "2026-09-01T00:00:00.000Z",
        "updated-at": "2026-09-01T00:00:00.000Z",
        revision: 1,
      },
      privateData: {
        results: {
          "m-1": [4, 1],
        },
        "bey-entries": {
          "player-a": [
            { parts: ["blade-a", "ratchet-c", "bit-a"] },
          ],
          "player-c": [
            { parts: ["opponent-only", "ratchet-y", "bit-y"] },
          ],
        },
      },
    },
  ],
};

describe("personalStats", () => {
  it("本人の通算・予選・決勝・直近成績と得失点を集計する", () => {
    const rows = buildPersonalMatchRows(personalData);
    const summary = summarizePersonalMatches(rows);

    expect(summary.matches).toBe(3);
    expect(summary.wins).toBe(2);
    expect(summary.losses).toBe(1);
    expect(summary["win-rate"]).toBe(66.7);
    expect(summary.qualifying.wins).toBe(2);
    expect(summary.final.losses).toBe(1);
    expect(summary["points-for"]).toBe(11);
    expect(summary["points-against"]).toBe(7);
    expect(summary["point-difference"]).toBe(4);
    expect(summary.recent.matches).toBe(3);
  });

  it("直近10試合は開催日・試合番号順で、境界の同順位は入力順を維持する", () => {
    const template = buildPersonalMatchRows(personalData)[0];
    const recent = (matchOrder: number, isWin: boolean) => ({ ...template, matchOrder, isWin });
    const older = { ...recent(99, true), heldOn: "2026-01-01" };
    const rows = [
      older, recent(1, true), recent(10, false), recent(5, false), recent(2, false),
      recent(9, false), recent(1, false), recent(7, false), recent(8, false),
      recent(4, false), recent(6, false), recent(3, false), recent(0, true),
    ];
    const before = structuredClone(rows);
    const summary = summarizePersonalMatches(rows);
    expect(summary.recent).toEqual({ matches: 10, wins: 1, losses: 9, "win-rate": 10 });
    expect(summary.matches).toBe(13);
    expect(summary.wins).toBe(3);
    expect(rows).toEqual(before);
  });

  it("採用パーツは相手を含めず本人の登録ベイだけを集計する", () => {
    const usage = buildOwnPartUsage(personalData.tournaments, personalData.playerId);

    expect(usage.some((row) => row.partId === "opponent-only")).toBe(false);
    expect(usage.find((row) => row.partId === "blade-a")).toMatchObject({
      count: 2,
      rate: 66.7,
    });
  });

  it("同レートを同順位にして現在順位とレート履歴を作る", () => {
    const publicData = {
      players: { version: 1, "generated-at": "", players: [] },
      ranking: [
        { "player-id": "player-x", rating: 1600, "rating-change": 0 },
        { "player-id": "player-y", rating: 1540, "rating-change": 1 },
        { "player-id": "player-a", rating: 1540, "rating-change": 20 },
        { "player-id": "player-z", rating: 1500, "rating-change": -10 },
      ],
      "rating-state": { version: 1, "last-tournament-id": "t-2", "updated-at": "", players: {} },
      parts: { version: 1, "updated-at": "", categories: [], parts: [] },
      tournaments: { version: 1, "generated-at": "", tournaments: [] },
      notices: { version: 1, "generated-at": "", notices: [] },
      statistics: {
        version: 1,
        "generated-at": "",
        settings: { tournament: 10, month: 10, cumulative: 10 },
        tournaments: [],
        months: [],
        cumulative: null,
      },
    };

    const standing = findPersonalStanding(publicData.ranking, "player-a");
    const history = buildPersonalRatingHistory(personalData.tournaments, "player-a");
    const overview = buildPersonalOverview(publicData, personalData, history);

    expect(standing).toEqual({ rank: 2, rating: 1540, "rating-change": 20 });
    expect(findPersonalStanding(publicData.ranking, "unlisted")).toBeNull();
    expect(findPersonalStanding([], "player-a")).toBeNull();
    expect(history.map((row) => row.placement)).toEqual([1, 2]);
    expect(overview["peak-rating"]).toBe(1540);
    expect(overview["tournament-count"]).toBe(2);
  });
});
