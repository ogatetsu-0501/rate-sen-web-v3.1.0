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

/** レート差・RD差・試合数・勝敗を変えて、保存値と復元値を比較します。 */
it("restores contributions across diverse rating periods and match orders", () => {
  for (const rating of [1000, 1500, 2000]) {
    for (const deviation of [30, 100, 200, 350]) {
      for (const count of [1, 3, 6, 12, 20]) {
        const state = { rating, deviation, volatility: 0.06, "absence-count": 0 };
        const results = Array.from({ length: count }, (_, index) => ({
          "match-id": String(index),
          "opponent-id": String(index % 7),
          "opponent-rating": 900 + (index * 137) % 1500,
          "opponent-deviation": 30 + (index * 53) % 321,
          score: index % 3 ? 1 : 0,
        }));
        const update = updateRating(state, results);
        // JSON往復後の値を使い、試合順も逆転させて復元します。
        const basis = JSON.parse(JSON.stringify({
          rating, deviation: update["contribution-deviation"],
        }));
        const restored = restoreMatchRatingContributions(basis.rating, basis.deviation, results.slice().reverse());
        const reordered = updateRating(state, results.slice().reverse());
        for (const result of results) {
          const id = result["match-id"];
          expect(restored[id]).toBeCloseTo(update["rating-contributions"][id], 10);
          expect(reordered["rating-contributions"][id]).toBeCloseTo(update["rating-contributions"][id], 8);
        }
        expect(reordered.state.rating).toBeCloseTo(update.state.rating, 8);
      }
    }
  }
});
