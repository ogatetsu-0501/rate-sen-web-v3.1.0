import { describe, expect, it } from "vitest";
import { buildStatisticsFromInputs } from "@core/statistics";
import type { PartsData } from "@shared/types";
import { isPublishedStatistics } from "../publicDataValidation";

const parts: PartsData = {
  version: 1,
  "updated-at": "",
  categories: [
    { "type-id": "Bl", name: "ブレード", "sort-order": 1, enabled: true },
    { "type-id": "Ra", name: "ラチェット", "sort-order": 2, enabled: true },
    { "type-id": "Bi", name: "ビット", "sort-order": 3, enabled: true },
  ],
  parts: [
    { "part-id": "Bl-0001", "type-id": "Bl", "part-name-id": "0001", name: "合成ブレード", enabled: true },
    { "part-id": "Ra-0001", "type-id": "Ra", "part-name-id": "0001", name: "合成ラチェット", enabled: true },
    { "part-id": "Bi-0001", "type-id": "Bi", "part-name-id": "0001", name: "合成ビット", enabled: true },
  ],
};

function generateStatistics() {
  return buildStatisticsFromInputs({
    parts,
    generatedAt: "2026-11-21T00:00:00Z",
    inputs: [{
      version: 1, revision: 1, "tournament-id": "synthetic-tournament",
      "tournament-name": "統計の合成大会", "held-on": "2026-11-20",
      "created-at": "2026-11-20T00:00:00Z", "finalized-at": "2026-11-20T01:00:00Z",
      "participant-entry-count": 2, "match-count": 1,
      entries: [{
        key: "synthetic-private-entry-key",
        beys: [{ parts: ["Bl-0001", "Ra-0001", "Bi-0001"] }],
        result: { wins: 1, losses: 0 },
      }],
    }],
  });
}

describe("公開統計の生成と読取契約", () => {
  it("計算側が生成した大会・月・累計をJSON経由で読み、非公開の入力キーは含まない", () => {
    const statistics = generateStatistics();
    expect(statistics.tournaments).toHaveLength(1);
    expect(statistics.months).toHaveLength(1);
    expect(statistics.cumulative).not.toBeNull();
    expect(statistics.tournaments[0]?.customs.some(group => group.scatter.length > 0)).toBe(true);
    const json = JSON.stringify(statistics);
    expect(json).not.toContain("synthetic-private-entry-key");
    expect(isPublishedStatistics(JSON.parse(json))).toBe(true);
  });

  it("計算出力と同じ入れ子でも、散布図の差分が文字列なら拒否する", () => {
    const statistics = generateStatistics();
    const row = statistics.tournaments[0]?.customs.find(group => group.scatter.length > 0)?.scatter.at(0);
    if (!row) throw new Error("散布図の合成データがありません");
    Object.assign(row, { "adoption-delta": "broken" });
    expect(isPublishedStatistics(statistics)).toBe(false);
  });
});

it.each(["registered-entry-count", "registered-bey-count"] as const)(
  "公開統計の%sは0を含む件数だけを受け付ける",
  key => {
    const statistics = generateStatistics();
    const period = statistics.tournaments[0];
    for (const count of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, 0]) {
      period[key] = count;
      expect(isPublishedStatistics(JSON.parse(JSON.stringify(statistics)))).toBe(count === 0);
    }
  },
);
