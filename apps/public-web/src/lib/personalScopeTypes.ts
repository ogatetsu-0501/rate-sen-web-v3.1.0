import type { PlayerRecord, PublicTournamentIndexEntry, WorkspaceRole } from "@shared/types";

export type PersonalScopePlayer = Pick<PlayerRecord, "management-id" | "player-name">;
export interface PersonalScope {
  role: WorkspaceRole | null;
  visiblePlayers: PersonalScopePlayer[];
  managedTournaments: PublicTournamentIndexEntry[];
}

/** Workerの正常応答。画面用の大会情報に変換する前はIDだけを受け取る。 */
export interface StaticPersonalScopeResponse {
  revision: number;
  role: PersonalScope["role"];
  players: PersonalScopePlayer[];
  "tournament-ids": string[];
}
