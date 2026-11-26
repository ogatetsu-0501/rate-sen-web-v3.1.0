import { describe, expect, it } from "vitest";
import type { PartsData } from "@shared/types";
import { collectPartAdditions } from "../masterPublication";

const previous: PartsData = {
  version: 1, "updated-at": "",
  categories: [{ "type-id": "Bl", name: "ブレード", enabled: true, "sort-order": 6, "next-part-number": 2 }],
  parts: [{ "part-id": "Bl-0001", "type-id": "Bl", "part-name-id": "0001", name: "既存", enabled: true }],
};

describe("パーツ下書きから独立追加を抽出する", () => {
  it("既存内容を保持して追加名だけを送信する", () => {
    const draft = structuredClone(previous);
    draft.categories[0]["next-part-number"] = 3;
    draft.parts.push({ "part-id": "Bl-0002", "type-id": "Bl", "part-name-id": "0002", name: "追加", enabled: true });
    expect(collectPartAdditions(previous, draft)).toEqual([{ "type-id": "Bl", name: "追加" }]);
  });
  it("名称変更・削除・種類変更を純粋追加として扱わない", () => {
    const renamed = structuredClone(previous);
    renamed.parts[0].name = "変更";
    expect(() => collectPartAdditions(previous, renamed)).toThrow("既存種類・パーツ");
    expect(() => collectPartAdditions(previous, { ...previous, parts: [] })).toThrow("既存種類・パーツ");
    const reordered = structuredClone(previous);
    reordered.categories[0]["sort-order"] = 1;
    expect(() => collectPartAdditions(previous, reordered)).toThrow("既存種類・パーツ");
  });
});
