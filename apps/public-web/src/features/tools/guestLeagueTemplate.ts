import { PRELIMINARY_GROUPS } from "@shared/constants";
import type { ScheduledMatch, TournamentRecord } from "@shared/types";
import {
  availablePreliminaryMatchCounts,
  buildPreliminarySchedule,
  defaultPreliminaryMatchCount,
} from "@core/index";

export const MIN_GUEST_PARTICIPANTS = 2;
export const MAX_GUEST_PARTICIPANTS = 12;

export interface GuestLeagueTemplate {
  participantIds: string[];
  matches: ScheduledMatch[];
}

function participantId(index: number): string {
  return `guest-${String.fromCharCode(97 + index)}`;
}

/** 公開ツールで、全員の試合数を揃えられる全ての選択肢を返します。 */
export function guestMatchCounts(participantCount: number): number[] {
  return availablePreliminaryMatchCounts(participantCount, 1);
}

/** 初期値は6試合とし、6が不可能な人数ではコア共通の有効値を使います。 */
export function defaultGuestMatchCount(participantCount: number): number {
  return defaultPreliminaryMatchCount(participantCount, 1);
}

/** A・B・C…と対応する仮参加者だけで、公開ツール用の対戦順を生成します。 */
export function buildGuestLeagueTemplate(
  participantCount: number,
  matchCount: number,
): GuestLeagueTemplate | null {
  const isParticipantCountValid = Number.isInteger(participantCount)
    && participantCount >= MIN_GUEST_PARTICIPANTS
    && participantCount <= MAX_GUEST_PARTICIPANTS;
  if (!isParticipantCountValid || !guestMatchCounts(participantCount).includes(matchCount)) {
    return null;
  }

  const participantIds = Array.from(
    { length: participantCount },
    (_, index) => participantId(index),
  );
  const tournament: TournamentRecord = {
    "tournament-id": "guest-round-robin-tool",
    "tournament-name": "",
    "held-on": "2026-01-01",
    "participant-ids": participantIds,
    "preliminary-league-count": 1,
    "preliminary-match-count": matchCount,
    "finals-advance-mode": "standard",
    "preliminary-groups": { [PRELIMINARY_GROUPS[0]]: participantIds },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": "",
    "placement-player-ids": [],
    "bey-entries": {},
    "finalized-at": "",
    "created-at": "",
    "updated-at": "",
    revision: 1,
  };

  return {
    participantIds,
    matches: buildPreliminarySchedule(tournament),
  };
}

/** 仮IDを、印刷面に表示するA・B・C…へ変換します。 */
export function guestParticipantLabel(
  participantIds: string[],
  participantIdValue: string,
): string {
  const index = participantIds.indexOf(participantIdValue);
  return index >= 0 ? String.fromCharCode(65 + index) : "?";
}
