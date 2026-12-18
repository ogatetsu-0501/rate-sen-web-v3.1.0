import { personalResultsFixture as personalData } from "./fixtures/personalResults";
import { describe, expect, it } from "vitest";
import {
  buildOwnPartUsage,
  buildPersonalMatchRows,
  buildPersonalOverview,
  buildPersonalRatingHistory,
  findPersonalStanding,
  summarizePersonalMatches,
} from "../personalStats";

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

  it("レートがない大会を省き、同日順・レート0・順位なしを区別する", () => {
    const [latest, earlier] = personalData.tournaments;
    const unrated = {
      ...latest,
      index: { ...latest.index, "tournament-id": "unrated", "held-on": "2026-12-01" },
      publicData: {
        ...latest.publicData,
        ratings: [{ "player-id": "player-b", rating: 1600, "rating-change": 0 }],
      },
    };
    const sameDay = {
      ...latest,
      index: { ...latest.index, "tournament-id": "same-day" },
      publicData: {
        ...latest.publicData,
        ratings: [{ "player-id": "player-a", rating: 0, "rating-change": 0 }],
        "placement-player-ids": ["player-b"],
      },
    };
    const inputs = [earlier, sameDay, unrated, latest];
    const before = structuredClone(inputs);
    expect(buildPersonalRatingHistory(inputs, "player-a").map(row => ({
      id: row.tournamentId, rating: row.rating, delta: row.ratingChange, place: row.placement,
    }))).toEqual([
      { id: "same-day", rating: 0, delta: 0, place: null },
      { id: "t-2", rating: 1540, delta: 20, place: 1 },
      { id: "t-1", rating: 1520, delta: 20, place: 2 },
    ]);
    expect(buildPersonalRatingHistory(inputs, "missing")).toEqual([]);
    expect(inputs).toEqual(before);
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
