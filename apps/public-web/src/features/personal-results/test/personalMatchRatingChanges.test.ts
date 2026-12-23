import { PRELIMINARY_ROUND } from "@shared/constants";
import { describe, expect, it } from "vitest";
import type { LoadedPersonalData } from "../types";
import { buildPersonalMatchRows } from "../personalStats";

describe("personal match rating changes", () => {
  it("本人と対戦相手の試合別レート変動を復号済みデータから取り出す", () => {
    const data = {
      playerId: "a",
      tournaments: [{
        index: {
          "tournament-id": "t1",
          "tournament-name": "大会",
          "held-on": "2026-10-15",
          month: "2026-10",
          "participant-ids": ["a", "b"],
          "top-four": [],
        },
        publicData: {
          "tournament-name": "大会",
          "held-on": "2026-10-15",
          "participant-ids": ["a", "b"],
          "preliminary-league-count": 1,
          "preliminary-match-count": 1,
          "finals-advance-mode": "standard",
          "preliminary-groups": { A: ["a", "b"] },
          "group-janken-orders": {},
          "confirmed-preliminary-rankings": { A: ["a", "b"] },
          "preliminary-finalized-at": "2026-10-15T00:00:00.000Z",
          "placement-player-ids": [],
          matches: [{
            "match-id": "m1",
            "player-1-id": "a",
            "player-2-id": "b",
            phase: "qualifying",
            group: "A",
            round: PRELIMINARY_ROUND,
            "match-order": 1,
            "is-forfeit": false,
          }],
          ratings: [],
          "finalized-at": "2026-10-15T00:00:00.000Z",
          "created-at": "2026-10-15T00:00:00.000Z",
          "updated-at": "2026-10-15T00:00:00.000Z",
          revision: 1,
        },
        privateData: {
          results: { m1: [4, 2] },
          "bey-entries": {},
          "rating-changes-by-match": {
            m1: { a: 12.4, b: -9.8 },
          },
        },
      }],
    } as LoadedPersonalData;

    expect(buildPersonalMatchRows(data)[0]).toMatchObject({
      ownRatingChange: 12.4,
      opponentRatingChange: -9.8,
    });

    // 新形式では保存済み変動がなくても、同じ開始状態から勝敗の寄与度を復元します。
    const privateData = data.tournaments[0].privateData;
    delete privateData["rating-changes-by-match"];
    const basis = { "rating-before": 1500, "deviation-before": 100, "rating-after": 1500, "contribution-deviation": 90 };
    privateData["match-rating-basis"] = { a: basis, b: basis };
    const row = buildPersonalMatchRows(data)[0];
    expect(row.ownRatingChange).toBe(22.2);
    expect(row.opponentRatingChange).toBeCloseTo(-(row.ownRatingChange ?? 0), 10);
    const player2 = { ...data, playerId: "b" };
    const before = structuredClone(player2);
    expect(buildPersonalMatchRows(player2)[0]).toMatchObject({
      opponentId: "a", ownScore: 2, opponentScore: 4, isWin: false,
      ownRatingChange: row.opponentRatingChange, opponentRatingChange: row.ownRatingChange,
    });
    expect(player2).toEqual(before);

    // 同点でも表示の勝敗と寄与度の既存ルールは別に維持します。
    privateData.results.m1 = [2, 2];
    expect(buildPersonalMatchRows(player2)[0]).toMatchObject({
      ownScore: 2, opponentScore: 2, isWin: false, ownRatingChange: 22.2, opponentRatingChange: -22.2,
    });

    privateData["rating-changes-by-match"] = { m1: { a: 5.6, b: -7.8 } };
    privateData["match-rating-basis"] = { a: basis };
    expect(buildPersonalMatchRows(player2)[0]).toMatchObject({ ownRatingChange: -7.8, opponentRatingChange: 5.6 });

    privateData["match-rating-basis"] = { a: basis, b: basis };
    data.tournaments[0].publicData.matches[0]["is-forfeit"] = true;
    expect(buildPersonalMatchRows(player2)[0]).toMatchObject({ ownRatingChange: -7.8, opponentRatingChange: 5.6 });
    delete privateData["rating-changes-by-match"];
    expect(buildPersonalMatchRows(data)[0].ownRatingChange).toBeNull();
  });
});
