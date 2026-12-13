import { PRELIMINARY_GROUPS } from "@shared/constants";
import type { PreliminaryGroupName, PreliminaryLeagueCount, RatingState } from "@shared/types";
import { assignPreliminaryGroups, preliminaryAssignmentRatingStates } from "@core/league";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { createEmptyGroupAssignments } from "./blankTournamentTemplate";
import { defaultMatchCountsByLeagueSize } from "./tournamentFormModel";

type GroupAssignments = ReturnType<typeof createEmptyGroupAssignments>;

/** 追加上限は守り、上限に達していても解除は許可します。 */
export function nextTournamentParticipants(ids: string[], playerId: string, limit: number): string[] | undefined {
  if (ids.includes(playerId)) return ids.filter(id => id !== playerId);
  return ids.length < limit ? [...ids, playerId] : undefined;
}

export function assignedTournamentPlayers(groups: GroupAssignments): string[] {
  return PRELIMINARY_GROUPS.flatMap(group => groups[group] ?? []).filter(id => !!id);
}

/** 空欄・重複・参加者以外の配置を、作成時と修正時で同じ基準で判定します。 */
export function hasCompleteTournamentAssignments(participants: string[], groups: GroupAssignments): boolean {
  const assigned = assignedTournamentPlayers(groups);
  const uniqueAssigned = new Set(assigned);
  return assigned.length === participants.length
    && uniqueAssigned.size === participants.length
    && participants.every(id => uniqueAssigned.has(id));
}

export function setTournamentGroupSlot(
  groups: GroupAssignments, group: PreliminaryGroupName, slot: number, playerId: string,
): GroupAssignments {
  return {
    ...groups,
    [group]: (groups[group] ?? []).map((current, index) => index === slot ? playerId : current),
  };
}

export function defaultTournamentLeagueDraft(participantCount: number, leagueCount: PreliminaryLeagueCount) {
  const matchCounts = defaultMatchCountsByLeagueSize(participantCount, leagueCount);
  return {
    matchCounts,
    matchCount: Object.values(matchCounts).at(0) ?? 0,
    assignments: createEmptyGroupAssignments(participantCount, leagueCount),
  };
}

/** 作成・修正が渡す開催基準を使い、同じ順位境界の抽選を行います。 */
export function drawTournamentGroups({
  ids, ratingStates, tournaments, target, seed, leagueCount,
}: {
  ids: string[];
  ratingStates: Record<string, RatingState>;
  tournaments: TournamentBundle[];
  target: Parameters<typeof preliminaryAssignmentRatingStates>[3];
  seed: () => string;
  leagueCount: PreliminaryLeagueCount;
}): GroupAssignments {
  const states = preliminaryAssignmentRatingStates(
    ids, ratingStates, tournaments.map(bundle => bundle.tournament), target,
  );
  return assignPreliminaryGroups(ids, states, seed(), leagueCount);
}
