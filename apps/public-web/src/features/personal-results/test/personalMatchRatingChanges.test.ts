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
    expect(row.ownRatingChange).toBeGreaterThan(0);
    expect(row.opponentRatingChange).toBeCloseTo(-(row.ownRatingChange ?? 0), 10);
    data.tournaments[0].publicData.matches[0]["is-forfeit"] = true;
    expect(buildPersonalMatchRows(data)[0].ownRatingChange).toBeNull();
  });
});
