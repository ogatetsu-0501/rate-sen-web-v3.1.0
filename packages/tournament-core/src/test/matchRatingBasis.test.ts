import { describe, expect, it } from "vitest";
import { buildMatchRatingBasis } from "@core/rating";
import type { TournamentRatingResult } from "@shared/types";

describe("buildMatchRatingBasis", () => {
  // 上限適用済みRDと復元用RDが異なる場合でも、元の精度を保持します。
  const before = { rating: 1500.123456, deviation: 350, volatility: 0.06, "absence-count": 0 };
  const after = { rating: 1500.234567, deviation: 350, volatility: 0.06, "absence-count": 0 };
  const player = { "management-id": "a", before, after, "rating-change": after.rating - before.rating };
  it("extracts unrounded values without volatility", () => {
    const result: TournamentRatingResult = {
      "tournament-id": "t", players: { a: { ...player, "contribution-deviation": 350.123456 } },
    };
    expect(buildMatchRatingBasis(result)).toEqual({ a: {
      "rating-before": before.rating, "deviation-before": before.deviation,
      "rating-after": after.rating, "contribution-deviation": 350.123456,
    } });
  });
  it("rejects missing legacy calculation deviation rather than guessing", () => {
    expect(() => buildMatchRatingBasis({ "tournament-id": "t", players: { a: player } })).toThrow();
  });
});
