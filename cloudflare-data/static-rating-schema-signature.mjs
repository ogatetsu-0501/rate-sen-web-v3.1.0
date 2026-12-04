// 署名の用途をコード更新から分離し、計画の基準版と変換後の照合値を固定します。
export const RATING_SCHEMA_CONFIRMATION = "REMOVE_VERIFIED_ABSENCE_COUNTS";
export const RATING_SCHEMA_FIELDS = ["expected-revision", "expected-active", "catalog-digest", "rating-digest",
  "history-digest", "unchanged-digest", "public-count", "history-count", "file-count"];
export function ratingSchemaMessage(input) {
  return new TextEncoder().encode(JSON.stringify(["beyrate-rating-schema-v1",
    ...RATING_SCHEMA_FIELDS.map(field => input[field]), input["update-token"], input.confirmation]));
}
