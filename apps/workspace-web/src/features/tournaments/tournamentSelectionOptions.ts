import type { TournamentRecord } from "@shared/types";

export interface TournamentSelectionOption {
  id: string;
  label: string;
}

export function tournamentSelectionOptions(
  entries: readonly { tournament: Pick<TournamentRecord, "tournament-id" | "held-on" | "tournament-name"> }[],
): TournamentSelectionOption[] {
  return entries.map(({ tournament }) => ({
    id: tournament["tournament-id"],
    label: `${tournament["held-on"]}｜${tournament["tournament-name"]}`,
  }));
}
