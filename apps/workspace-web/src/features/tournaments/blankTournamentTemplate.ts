import {
  PRELIMINARY_GROUPS,
} from "@shared/constants";
import type {
  FinalsAdvanceMode,
  PreliminaryGroupName,
  PreliminaryLeagueCount,
  PreliminaryMatchCountsByLeagueSize,
  ScheduledMatch,
  TournamentRecord,
} from "@shared/types";
import {
  buildPreliminarySchedule,
  leagueCapacitiesFor,
} from "@core/index";

export interface BlankLeagueTemplate {
  groupName: PreliminaryGroupName;
  playerIds: string[];
  matches: ScheduledMatch[];
}

function slotId(groupName: PreliminaryGroupName, slotIndex: number): string {
  return `blank-${groupName.toLowerCase()}-${slotIndex + 1}`;
}

/** 人数・リーグ数・試合数だけから、印刷用の空欄リーグ表を組み立てます。 */
export function buildBlankLeagueTemplates(
  participantCount: number,
  leagueCount: PreliminaryLeagueCount,
  matchCount: number,
  matchCountsByLeagueSize: PreliminaryMatchCountsByLeagueSize,
  finalsMode: FinalsAdvanceMode,
): BlankLeagueTemplate[] {
  if (!participantCount) {
    return [];
  }

  const capacities = leagueCapacitiesFor(participantCount, leagueCount);
  const groups: Partial<Record<PreliminaryGroupName, string[]>> = {};

  for (let groupIndex = 0; groupIndex < capacities.length; groupIndex += 1) {
    const groupName = PRELIMINARY_GROUPS[groupIndex];
    groups[groupName] = Array.from(
      { length: capacities[groupIndex] },
      (_, slotIndex) => slotId(groupName, slotIndex),
    );
  }

  const participantIds = PRELIMINARY_GROUPS.flatMap((groupName) => {
    return groups[groupName] ?? [];
  });

  const templateTournament: TournamentRecord = {
    "tournament-id": "blank-template",
    "tournament-name": "",
    "held-on": "2026-01-01",
    "participant-ids": participantIds,
    "preliminary-league-count": leagueCount,
    "preliminary-match-count": matchCount,
    "preliminary-match-counts-by-league-size": structuredClone(matchCountsByLeagueSize),
    "finals-advance-mode": leagueCount === 1 ? "standard" : finalsMode,
    "preliminary-groups": groups,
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

  const matches = buildPreliminarySchedule(templateTournament);
  return PRELIMINARY_GROUPS.flatMap((groupName) => {
    const playerIds = groups[groupName] ?? [];
    if (!playerIds.length) {
      return [];
    }
    return [{ groupName, playerIds, matches }];
  });
}

/** 手動配置用に、各リーグのA/B/C…枠数ぶん空文字を作ります。 */
export function createEmptyGroupAssignments(
  participantCount: number,
  leagueCount: PreliminaryLeagueCount,
): Partial<Record<PreliminaryGroupName, string[]>> {
  const capacities = leagueCapacitiesFor(participantCount, leagueCount);
  const groups: Partial<Record<PreliminaryGroupName, string[]>> = {};

  for (let groupIndex = 0; groupIndex < capacities.length; groupIndex += 1) {
    groups[PRELIMINARY_GROUPS[groupIndex]] = Array.from(
      { length: capacities[groupIndex] },
      () => "",
    );
  }
  return groups;
}
