import { describe, expect, it } from "vitest";
import { createInitialRatingState, updateRating } from "../glicko2";

describe("Glicko-2 match rating contributions", () => {
  it("各試合の寄与を合計すると大会全体のレート変動になる", () => {
    const before = createInitialRatingState();
    const update = updateRating(before, [
      {
        "match-id": "win",
        "opponent-id": "p2",
        "opponent-rating": 1550,
        "opponent-deviation": 120,
        score: 1,
      },
      {
        "match-id": "loss",
        "opponent-id": "p3",
        "opponent-rating": 1450,
        "opponent-deviation": 120,
        score: 0,
      },
    ]);

    const contributionTotal = Object.values(update["rating-contributions"])
      .reduce((sum, value) => sum + value, 0);

    expect(update["rating-contributions"].win).toBeGreaterThan(0);
    expect(update["rating-contributions"].loss).toBeLessThan(0);
    expect(contributionTotal).toBeCloseTo(update.state.rating - before.rating, 10);
  });
});
