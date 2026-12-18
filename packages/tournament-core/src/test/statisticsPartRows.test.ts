import { expect, it } from "vitest";
import { buildStatisticsFromInputs } from "@core/statistics";
import type { BuildStatisticsFromInputsRequest } from "@shared/types";

it("公開ブレード統計は採用率・勝率・日本語名の順で並び、同名同率はマスター順を保つ", () => {
  const catalog = [
    ["09", "未採用"], ["08", "ア"], ["07", "ワ"], ["06", "カ"], ["05", "イ"],
    ["04", "イ"], ["03", "ン"], ["02", "オ"], ["01", "キ"],
  ];
  function entry(key: string, ids: string[], wins: number, losses: number) {
    return { key, beys: ids.map(id => ({ parts: ["Bl-" + id] })), result: { wins, losses } };
  }
  const time = "2026-12-01T00:00:00Z";
  const request: BuildStatisticsFromInputsRequest = {
    parts: {
      version: 1, "updated-at": time,
      categories: [{ "type-id": "Bl", name: "ブレード", "sort-order": 1, enabled: true }],
      parts: catalog.map(([id, name]) => ({
        "part-id": "Bl-" + id, "part-name-id": id, "type-id": "Bl", name, enabled: true,
      })),
    },
    inputs: [{
      version: 1, revision: 1, "tournament-id": "sample", "tournament-name": "合成大会",
      "held-on": "2026-12-01", "created-at": time, "finalized-at": time,
      "participant-entry-count": 4, "match-count": 2,
      entries: [
        entry("a", ["04", "06", "03"], 1, 0),
        entry("b", ["05", "02", "01"], 1, 0),
        entry("c", ["03", "07", "01"], 0, 2),
        entry("d", ["03", "08", "01"], 0, 0),
      ],
    }],
  };
  const original = structuredClone(request);
  const result = buildStatisticsFromInputs(request);
  expect(result.months).toHaveLength(1);
  expect(result.tournaments).toHaveLength(1);
  if (!result.cumulative) throw new Error("合成大会の累計がありません。");
  for (const period of [result.cumulative, ...result.months, ...result.tournaments]) {
    const rows = period.parts.find(section => section.key === "blade")?.rows;
    expect(rows?.map(row => [row.key, row["adoption-rate"], row["win-rate"]])).toEqual([
      ["Bl-01", 75, 33.3], ["Bl-03", 75, 33.3],
      ["Bl-05", 25, 100], ["Bl-04", 25, 100], ["Bl-02", 25, 100], ["Bl-06", 25, 100],
      ["Bl-07", 25, 0], ["Bl-08", 25, null],
    ]);
  }
  expect(request).toStrictEqual(original);
});
