import { describe, expect, it } from "vitest";
import type { PublicStatisticsPeriod } from "@shared/types";
import { buildAdoptionOverviewRows } from "../components/PublicStatisticsDashboard";

function metric(
  key: string,
  name: string,
  adoptionCount: number,
  adoptionDenominator: number,
  adoptionRate: number,
  overallAdoptionRate?: number,
) {
  return {
    key,
    name,
    "adoption-count": adoptionCount,
    "adoption-denominator": adoptionDenominator,
    "adoption-rate": adoptionRate,
    ...(overallAdoptionRate === undefined ? {} : { "overall-adoption-rate": overallAdoptionRate }),
    wins: 0,
    losses: 0,
    "match-count": 0,
    "win-rate": null,
  };
}

describe("public statistics dashboard", () => {
  it("全パーツ上位は条件付き率や使用シェアではなく全参加枠に対する採用率で比較する", () => {
    const period: PublicStatisticsPeriod = {
      "scope-type": "tournament",
      "scope-key": "t-1",
      label: "test",
      "participant-entry-count": 10,
      "registered-entry-count": 10,
      "registered-bey-count": 30,
      "coverage-rate": 100,
      "match-count": 0,
      parts: [
        {
          key: "lock-chip",
          label: "ロックチップ",
          "sort-order": 1,
          "denominator-label": "ロックチップ採用者を100%として算出",
          rows: [metric("lock:plastic", "プラロックチップ", 8, 8, 100)],
          "sub-rows": [metric("Lo-1", "ユニコーン", 3, 8, 37.5)],
        },
        {
          key: "blade",
          label: "ブレード",
          "sort-order": 2,
          "denominator-label": "統計対象の参加枠を100%として算出",
          rows: [metric("Bl-1", "ブレードA", 4, 10, 40)],
        },
        {
          key: "assist-blade",
          label: "アシストブレード",
          "sort-order": 3,
          "denominator-label": "対象ベイを100%として算出",
          rows: [metric("AsBl-1", "アシストA", 6, 6, 100, 20)],
        },
      ],
      customs: [],
    };

    expect(buildAdoptionOverviewRows(period)).toEqual([
      { key: "Bl-1", name: "ブレードA", adoptionRate: 40 },
      { key: "Lo-1", name: "ユニコーン", adoptionRate: 30 },
      { key: "AsBl-1", name: "アシストA", adoptionRate: 20 },
    ]);
  });
});
