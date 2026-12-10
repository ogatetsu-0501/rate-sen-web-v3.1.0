import { describe, expect, it } from "vitest";
import { createAccumulator, metricEntry } from "../statistics/metrics";

describe("統計の使用率欄", () => {
  it("分母がない場合は使用率欄とラベルを出力しない", () => {
    const entry = metricEntry("sample", "合成データ", createAccumulator(), 0, undefined, "合成ラベル");
    expect(Object.keys(entry).filter(key => key.startsWith("usage-"))).toEqual([]);
  });

  it("分母が0なら使用率を0とし、空ラベルを省略する", () => {
    const entry = metricEntry("sample", "合成データ", createAccumulator(), 0, 0, "");
    expect(entry).toMatchObject({ "usage-count": 0, "usage-denominator": 0, "usage-share": 0 });
    expect(entry).not.toHaveProperty("usage-label");
  });

  it("分母が正なら使用率と指定ラベルを返す", () => {
    const accumulator = { ...createAccumulator(), usageCount: 2 };
    const entry = metricEntry("sample", "合成データ", accumulator, 4, 3, "合成ラベル");
    expect(entry).toMatchObject({
      "usage-count": 2, "usage-denominator": 3, "usage-share": 66.7, "usage-label": "合成ラベル",
    });
  });
});
