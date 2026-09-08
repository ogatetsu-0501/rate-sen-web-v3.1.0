import type { PlayerRecord } from "@shared/types";
import type {
  ParticipantRosterPage,
  ParticipantRosterParticipant,
} from "./types";

export const DEFAULT_PARTICIPANT_ROSTER_ROWS_PER_PAGE = 20;
export const MIN_PARTICIPANT_ROSTER_ROWS_PER_PAGE = 10;
export const MAX_PARTICIPANT_ROSTER_ROWS_PER_PAGE = 35;

/**
 * 大会の参加者順を維持したまま、名簿印刷に必要な最小情報へ変換します。
 * 選手データが見つからない場合も行自体は残し、現地で追記できるよう名前だけ空欄にします。
 */
export function buildParticipantRosterParticipants(
  participantIds: string[],
  players: PlayerRecord[],
): ParticipantRosterParticipant[] {
  const playersById = new Map(players.map((player) => [player["management-id"], player]));

  return participantIds.map((participantId) => {
    const player = playersById.get(participantId);
    return {
      "management-id": participantId,
      "player-name": player?.["player-name"] ?? "",
    };
  });
}

/**
 * 1ページの行数に合わせて名簿を分割します。
 * 最終ページにも空欄行を補い、現地追加の参加者を書き込める余白を残します。
 */
export function buildParticipantRosterPages(
  participants: ParticipantRosterParticipant[],
  rowsPerPage: number,
): ParticipantRosterPage[] {
  const normalizedRowsPerPage = Math.max(1, Math.floor(rowsPerPage));
  const pageCount = Math.max(1, Math.ceil(participants.length / normalizedRowsPerPage));
  const pages: ParticipantRosterPage[] = [];

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const startIndex = pageIndex * normalizedRowsPerPage;
    const pageParticipants = participants.slice(startIndex, startIndex + normalizedRowsPerPage);
    const rows: Array<ParticipantRosterParticipant | null> = [...pageParticipants];

    while (rows.length < normalizedRowsPerPage) {
      rows.push(null);
    }

    pages.push({
      "page-number": pageIndex + 1,
      rows,
    });
  }

  return pages;
}
