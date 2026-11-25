import { describe, expect, it } from "vitest";
import { updateRating, restoreMatchRatingContributions } from "@core/glicko2";

describe("updateRating", () => {
  it("Glicko-2論文の公式例と一致する", () => {
    const result = updateRating(
      {
        rating: 1500,
        deviation: 200,
        volatility: 0.06,
        "absence-count": 0,
      },
      [
        {
          "match-id": "1",
          "opponent-id": "a",
          "opponent-rating": 1400,
          "opponent-deviation": 30,
          score: 1,
        },
        {
          "match-id": "2",
          "opponent-id": "b",
          "opponent-rating": 1550,
          "opponent-deviation": 100,
          score: 0,
        },
        {
          "match-id": "3",
          "opponent-id": "c",
          "opponent-rating": 1700,
          "opponent-deviation": 300,
          score: 0,
        },
      ],
    );

    expect(result.state.rating).toBeCloseTo(1464.06, 1);
    expect(result.state.deviation).toBeCloseTo(151.52, 1);
    expect(result.state.volatility).toBeCloseTo(0.059996, 5);
  });
});


it("restores match contributions even when wins and losses cancel", () => {
  const state = { rating: 1500, deviation: 100, volatility: 0.06, "absence-count": 0 };
  const results = [
    { "match-id": "win", "opponent-id": "b", "opponent-rating": 1500, "opponent-deviation": 100, score: 1 },
    { "match-id": "loss", "opponent-id": "c", "opponent-rating": 1500, "opponent-deviation": 100, score: 0 },
  ];
  const update = updateRating(state, results);
  const restored = restoreMatchRatingContributions(state.rating, update.state.deviation, results);
  expect(restored.win).toBeCloseTo(update["rating-contributions"].win, 10);
  expect(restored.loss).toBeCloseTo(update["rating-contributions"].loss, 10);
  expect(restored.win).toBeGreaterThan(0);
  expect(restored.loss).toBeLessThan(0);
});

/** RD上限で切り詰められる場合も、計算用RDで元の寄与度を復元します。 */
it("restores contributions when final deviation is capped", () => {
  const state = { rating: 1500, deviation: 350, volatility: 0.06, "absence-count": 0 };
  const results = [
    { "match-id": "m", "opponent-id": "b", "opponent-rating": 4000, "opponent-deviation": 30, score: 0 },
  ];
  const update = updateRating(state, results);
  expect(update.state.deviation).toBe(350);
  expect(update["contribution-deviation"]).toBeGreaterThan(350);
  const restored = restoreMatchRatingContributions(state.rating, update["contribution-deviation"], results);
  expect(restored.m).toBeCloseTo(update["rating-contributions"].m, 10);
});

/** 不戦勝などで計算対象の対戦がない場合は空の結果を返します。 */
it("restores an empty match list", () => {
  expect(restoreMatchRatingContributions(1500, 350, [])).toEqual({});
});
