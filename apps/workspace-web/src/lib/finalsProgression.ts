import { nextFinalsMatch } from "@core/bracket";
import { currentTimestamp } from "@shared/date";
import type { MatchRecord, ScheduledMatch } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";

function finalMatchKey(match: Pick<MatchRecord | ScheduledMatch,
  "round-name" | "player-1-management-id" | "player-2-management-id"
>): string {
  const playerIds = [
    match["player-1-management-id"],
    match["player-2-management-id"],
  ].sort();
  return `${match["round-name"]}:${playerIds.join(":")}`;
}

function createPendingFinalMatch(
  scheduledMatch: ScheduledMatch,
  matches: MatchRecord[],
): MatchRecord {
  const timestamp = currentTimestamp();
  const lastOrder = matches.reduce((largestOrder, match) => {
    return Math.max(largestOrder, match["match-order"]);
  }, 0);
  return {
    "match-id": `match-${crypto.randomUUID()}`,
    "player-1-management-id": scheduledMatch["player-1-management-id"],
    "player-2-management-id": scheduledMatch["player-2-management-id"],
    "player-1-score": null,
    "player-2-score": null,
    "round-name": scheduledMatch["round-name"],
    "group-name": "",
    "is-forfeit": false,
    "match-order": lastOrder + 1,
    status: "pending",
    "created-at": timestamp,
    "updated-at": timestamp,
  };
}

export function ensureNextFinalMatch(bundle: TournamentBundle): TournamentBundle {
  const nextMatch = nextFinalsMatch(bundle.tournament, bundle.matches);
  if (!nextMatch) {
    return bundle;
  }
  const nextMatchKey = finalMatchKey(nextMatch);
  const hasExistingMatch = bundle.matches.some((match) => finalMatchKey(match) === nextMatchKey);
  if (hasExistingMatch) {
    return bundle;
  }
  const pendingMatch = createPendingFinalMatch(nextMatch, bundle.matches);
  return { ...bundle, matches: [...bundle.matches, pendingMatch] };
}
