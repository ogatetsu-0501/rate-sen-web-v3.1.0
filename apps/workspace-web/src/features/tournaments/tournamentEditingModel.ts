import { buildPreliminarySchedule } from "@core/schedule";
import { PRELIMINARY_ROUND } from "@shared/constants";
import type { MatchRecord, TournamentRecord } from "@shared/types";

export function createPreliminaryMatches(
  tournament: TournamentRecord,
  timestamp: string,
): MatchRecord[] {
  const tournamentFormat = tournament["tournament-format"] ?? "league-and-tournament";
  if (tournamentFormat === "tournament-only") {
    return [];
  }
  return buildPreliminarySchedule(tournament).map((scheduledMatch) => ({
    "match-id": `match-${crypto.randomUUID()}`,
    "player-1-management-id": scheduledMatch["player-1-management-id"],
    "player-2-management-id": scheduledMatch["player-2-management-id"],
    "player-1-score": null,
    "player-2-score": null,
    "round-name": PRELIMINARY_ROUND,
    "group-name": scheduledMatch["group-name"],
    "is-forfeit": false,
    "match-order": scheduledMatch["match-order"],
    status: "pending",
    "created-at": timestamp,
    "updated-at": timestamp,
  }));
}

export function participantKey(playerIds: string[]): string {
  return [...playerIds].sort().join(":");
}

export function placementIdsForParticipants(
  placementPlayerIds: string[],
  participantIds: string[],
): string[] {
  return placementPlayerIds.filter((playerId) => participantIds.includes(playerId));
}
