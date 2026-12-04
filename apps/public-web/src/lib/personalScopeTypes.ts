import type { PlayerRecord, PublicTournamentIndexEntry, WorkspaceRole } from "@shared/types";

export type PersonalScopePlayer = Pick<PlayerRecord, "management-id" | "player-name">;
export interface PersonalScope {
  role: WorkspaceRole | null;
  visiblePlayers: PersonalScopePlayer[];
  managedTournaments: PublicTournamentIndexEntry[];
}
