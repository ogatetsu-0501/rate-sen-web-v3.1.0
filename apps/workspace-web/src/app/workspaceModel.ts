import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";

export const EMPTY_DATA: WorkspaceData = {
  players: [],
  tournaments: [],
  notices: [],
  "rating-state": null,
};

export function replaceTournamentBundle(
  data: WorkspaceData,
  replacement: TournamentBundle,
): WorkspaceData {
  return {
    ...data,
    tournaments: data.tournaments.map((bundle) => {
      return bundle.tournament["tournament-id"] === replacement.tournament["tournament-id"]
        ? replacement
        : bundle;
    }),
  };
}

