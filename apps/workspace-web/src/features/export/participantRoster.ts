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

/** 帳票出力では、チェックした順ではなく選手一覧の順を維持します。 */
export function buildSelectedRosterParticipants(
  players: readonly PlayerRecord[],
  selectedIds: ReadonlySet<string>,
): ParticipantRosterParticipant[] {
  if (selectedIds.size === 0) return [];
  const orderedIds: string[] = [];
  const namesById = new Map<string, string>();
  for (const player of players) {
    const id = player["management-id"];
    if (orderedIds.length < PARTICIPANT_ROSTER_ROW_COUNT && selectedIds.has(id)) {
      orderedIds.push(id);
      namesById.set(id, player["player-name"]);
    } else if (namesById.has(id)) {
      // 重複IDがあっても、21件目以降を含め元の処理と同じく最後の名前を使います。
      namesById.set(id, player["player-name"]);
    }
  }
  return orderedIds.map(id => ({
    "management-id": id,
    "player-name": namesById.get(id) ?? "",
  }));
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
