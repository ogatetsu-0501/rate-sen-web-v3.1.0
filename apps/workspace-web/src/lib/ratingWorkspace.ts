import { currentTimestamp } from "@shared/date";
import type { RatingState, RatingStateDocument, TournamentRecord } from "@shared/types";
import { calculateTournamentRatingPeriod, createInitialRatingState } from "@core/index";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";

function finalizedAscending(tournaments: TournamentBundle[]): TournamentBundle[] {
  return tournaments
    .filter((bundle) => !!bundle.tournament["finalized-at"])
    .sort((left, right) => {
      return left.tournament["held-on"].localeCompare(right.tournament["held-on"])
        || left.tournament["created-at"].localeCompare(right.tournament["created-at"]);
    });
}

function completeStates(
  playerIds: string[],
  states: Record<string, RatingState>,
): Record<string, RatingState> {
  return Object.fromEntries(playerIds.map((playerId) => [
    playerId,
    states[playerId] ?? createInitialRatingState(),
  ]));
}

/**
 * 確定済み大会を開催順に最初から再計算します。
 * 運用期間が短く大会数も小さいため、Firestoreのレートスナップショットを持たず
 * 単純な全再計算に寄せて正本を1つにします。
 */
export function recalculateWorkspaceData(source: WorkspaceData): WorkspaceData {
  const replacements = new Map<string, TournamentRecord>();
  let states: Record<string, RatingState> = {};
  const finalized = finalizedAscending(source.tournaments);

  for (const bundle of finalized) {
    const period = calculateTournamentRatingPeriod(
      source.players,
      bundle.tournament,
      bundle.matches,
      states,
    );
    states = period["next-states"];
    replacements.set(bundle.tournament["tournament-id"], {
      ...bundle.tournament,
      "public-ratings": period["public-ratings"],
    });
  }

  const playerIds = source.players.map((player) => player["management-id"]);
  const ratingState: RatingStateDocument = {
    version: 1,
    "last-tournament-id": finalized.at(-1)?.tournament["tournament-id"] ?? "",
    "updated-at": currentTimestamp(),
    players: completeStates(playerIds, states),
  };

  return {
    ...source,
    tournaments: source.tournaments.map((bundle) => ({
      ...bundle,
      tournament: replacements.get(bundle.tournament["tournament-id"])
        ?? bundle.tournament,
    })),
    "rating-state": ratingState,
  };
}
