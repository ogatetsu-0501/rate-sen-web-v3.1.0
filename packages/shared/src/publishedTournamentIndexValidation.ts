import type { PublicTournamentIndexEntry } from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

/** 公開・管理に渡す大会一覧の各行を、同じ型で確認します。 */
export function isPublicTournamentIndexEntry(value: unknown): value is PublicTournamentIndexEntry {
  if (!isRecord(value)) return false;
  return typeof value["tournament-id"] === "string"
    && typeof value["tournament-name"] === "string"
    && typeof value["held-on"] === "string"
    && typeof value.month === "string"
    && isStringList(value["participant-ids"]) && isStringList(value["top-four"])
    && (value["asset-path"] === undefined || typeof value["asset-path"] === "string")
    && (value["created-by-uid"] === undefined || typeof value["created-by-uid"] === "string")
    && (value["owner-uid"] === undefined || typeof value["owner-uid"] === "string")
    && (value["manager-uids"] === undefined || isStringList(value["manager-uids"]));
}
