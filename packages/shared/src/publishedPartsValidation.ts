import type { PartsData } from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** 公開パーツマスターの版と、分類・パーツ各行の形式を確認します。 */
export function isPublishedParts(value: unknown): value is PartsData {
  return isRecord(value) && Number.isSafeInteger(value.version)
    && typeof value["updated-at"] === "string"
    && Array.isArray(value.categories) && value.categories.every(category => isRecord(category)
      && typeof category["type-id"] === "string" && typeof category.name === "string"
      && typeof category["sort-order"] === "number" && Number.isFinite(category["sort-order"])
      && typeof category.enabled === "boolean"
      && (category["next-part-number"] === undefined
        || (typeof category["next-part-number"] === "number" && Number.isFinite(category["next-part-number"]))))
    && Array.isArray(value.parts) && value.parts.every(part => isRecord(part)
      && typeof part["part-id"] === "string" && typeof part["type-id"] === "string"
      && typeof part["part-name-id"] === "string" && typeof part.name === "string"
      && typeof part.enabled === "boolean");
}
