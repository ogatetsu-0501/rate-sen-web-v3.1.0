import type { PartsData } from "@shared/types";

/** 保存時刻を選べる空のパーツマスターを、テストごとに独立した配列で作ります。 */
export function workspaceEmptyParts(updatedAt = ""): PartsData {
  return { version: 1, "updated-at": updatedAt, categories: [], parts: [] };
}
