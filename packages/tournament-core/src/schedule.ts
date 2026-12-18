import { PRELIMINARY_GROUPS, PRELIMINARY_ROUND } from "@shared/constants";
import type { ScheduledMatch, TournamentRecord } from "@shared/types";
import { buildMatches } from "./schedule/roundRobinPairs";
import { optimizedRoute } from "./schedule/routeOptimization";

export { nextPendingResultMatch, sortMatchesForResultEntry, sortPreliminaryMatchesForEntry } from "./schedule/resultEntry";
export { excludedPreliminaryPairKeys } from "./schedule/roundRobinPairs";
export { consecutiveMatchCount } from "./schedule/routeMetrics";

/** 連戦回避と消化試合数の均等化を優先し、グループごとの対戦番号を1から振ります。 */
export function buildPreliminarySchedule(
  tournament: TournamentRecord,
): ScheduledMatch[] {
  const matches = buildMatches(tournament);
  const scheduledMatches: ScheduledMatch[] = [];

  for (const groupName of PRELIMINARY_GROUPS) {
    const groupMatches = matches.filter((match) => match["group-name"] === groupName);
    const playerIds = tournament["preliminary-groups"][groupName] ?? [];
    const matchCount = tournament["preliminary-match-counts-by-league-size"]?.[`size-${playerIds.length}`]
      ?? tournament["preliminary-match-count"];
    const route = optimizedRoute(groupMatches, playerIds, matchCount);
    const scheduledGroupMatches: ScheduledMatch[] = route.map((matchIndex, index) => ({
      ...groupMatches[matchIndex],
      "round-name": PRELIMINARY_ROUND,
      "match-order": index + 1,
    }));
    scheduledMatches.push(...scheduledGroupMatches);
  }

  return scheduledMatches;
}
