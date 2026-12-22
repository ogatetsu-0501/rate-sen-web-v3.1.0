import { isRatingPriorityBracketSlots } from "@shared/tournament-seed-slots.mjs";

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

function isLeagueMap(value: unknown): boolean {
  return isRecord(value) && Object.values(value).every(isStringList);
}

/** 公開表示が使わない、管理の復元に必要な大会属性も照合します。 */
export function assertPublishedTournamentMetadata(value: unknown, id: string): void {
  const isTournamentMetadataValid = isRecord(value)
    && ["tournament-name", "preliminary-finalized-at", "finalized-at", "created-at", "updated-at"]
      .every(key => typeof value[key] === "string")
    && (value["preliminary-league-count"] === 1 || value["preliminary-league-count"] === 2 || value["preliminary-league-count"] === 3)
    && Number.isSafeInteger(value["preliminary-match-count"])
    && Number.isSafeInteger(value.revision)
    && (value["finals-advance-mode"] === "standard" || value["finals-advance-mode"] === "balanced")
    && (value["tournament-format"] == null || value["tournament-format"] === "league-and-tournament"
      || value["tournament-format"] === "league-only" || value["tournament-format"] === "tournament-only")
    && ["created-by-uid", "owner-uid"].every(key => value[key] == null || typeof value[key] === "string")
    && ["manager-uids", "tournament-seed-player-ids"].every(key => value[key] == null || isStringList(value[key]))
    && (value["tournament-seed-slots"] === undefined || (
      value["tournament-format"] === "tournament-only"
      && isRatingPriorityBracketSlots(value["tournament-seed-slots"], value["participant-ids"])
    ))
    && ["finals-third-place-match", "collect-bey-data"].every(key => value[key] == null || typeof value[key] === "boolean")
    && ["preliminary-groups", "group-janken-orders", "confirmed-preliminary-rankings"].every(key => isLeagueMap(value[key]))
    && ["preliminary-match-counts-by-league-size", "finals-advance-counts"].every(key => {
      const counts = value[key];
      return counts == null || (isRecord(counts) && Object.values(counts).every(Number.isSafeInteger));
    })
    && isStringList(value["placement-player-ids"]);
  if (!isTournamentMetadataValid) throw new Error(`大会 ${id} の公開大会属性の形式が不正です。`);
}
