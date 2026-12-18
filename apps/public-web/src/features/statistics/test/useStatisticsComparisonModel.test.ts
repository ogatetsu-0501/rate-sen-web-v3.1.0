import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useStatisticsComparisonModel } from "../useStatisticsComparisonModel";
import { parts, tournament } from "./fixtures/authenticatedStatistics";

it("比較範囲だけを変えても本人の集計は保持され、無効な範囲と未選択構成を識別する", () => {
  const decryptedTournaments = [tournament];
  const { result, rerender } = renderHook(({ rangeMin, rangeMax, key }) => useStatisticsComparisonModel({
    decryptedTournaments, selectedPlayerId: "p1", parts, featureType: "blade",
    rangeMin, rangeMax, requestedFeatureKey: key,
  }), { initialProps: { rangeMin: "0", rangeMax: "", key: "" } });

  const first = result.current;
  expect(first.ownSummary.matches).toBeGreaterThan(0);
  expect(first.featureKey).toBe(first.featureOptions[0]?.key);
  expect(first.overallChart.data.labels).toEqual(["自分", "0以上", "全体"]);

  rerender({ rangeMin: "1900", rangeMax: "1200", key: "not-selected" });
  expect(result.current.range).toMatchObject({ label: "下限は上限以下にしてください", available: false });
  expect(result.current.ownSummary).toBe(first.ownSummary);
  expect(result.current.allSummary).toBe(first.allSummary);
  expect(result.current.featureKey).toBe(first.featureKey);
  expect(result.current.overallChart.data.labels).toEqual(["自分", "下限は上限以下にしてください", "全体"]);
});
