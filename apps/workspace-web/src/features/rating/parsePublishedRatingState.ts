import type { RatingStateDocument } from "@shared/types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isPublishedRatingState(value: unknown): value is RatingStateDocument {
  return isRecord(value) && value.version === 1
    && typeof value["last-tournament-id"] === "string"
    && typeof value["updated-at"] === "string"
    && isRecord(value.players)
    && Object.values(value.players).every(player => isRecord(player)
      && Number.isFinite(player.rating)
      && Number.isFinite(player.deviation)
      && Number.isFinite(player.volatility)
      && (player["last-participated-on"] === undefined || typeof player["last-participated-on"] === "string"));
}

/** 型だけでは保証できない公開レートを、管理画面に渡す前に検証します。 */
export function parsePublishedRatingState(value: unknown): RatingStateDocument {
  if (!isPublishedRatingState(value)) throw new Error("公開済みのレートデータの形式が不正です。");
  return value;
}
