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
  /** 新版の通常管理者だけに返す認可根拠。旧Workerの応答には存在しません。 */
  "own-player-ids"?: string[];
  "managed-tournament-ids"?: string[];
}
