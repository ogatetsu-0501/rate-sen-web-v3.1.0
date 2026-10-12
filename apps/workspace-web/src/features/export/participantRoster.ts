import type { PlayerRecord } from "@shared/types";
import type { ParticipantRosterParticipant } from "./types";

export const PARTICIPANT_ROSTER_ROW_COUNT = 21;

export function buildParticipantRosterParticipants(
  participantIds: string[],
  players: PlayerRecord[],
): ParticipantRosterParticipant[] {
  const playersById = new Map(players.map((player) => [player["management-id"], player]));

  return participantIds
    .slice(0, PARTICIPANT_ROSTER_ROW_COUNT)
    .map((participantId) => {
      const player = playersById.get(participantId);
      return {
        "management-id": participantId,
        "player-name": player?.["player-name"] ?? "",
      };
    });
}

export function buildParticipantRosterRows(
  participants: ParticipantRosterParticipant[],
): Array<ParticipantRosterParticipant | null> {
  const rows: Array<ParticipantRosterParticipant | null> = participants
    .slice(0, PARTICIPANT_ROSTER_ROW_COUNT);

  while (rows.length < PARTICIPANT_ROSTER_ROW_COUNT) {
    rows.push(null);
  }

  return rows;
}
