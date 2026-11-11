import type {
  PlayerRecord,
  TournamentRecord,
  WorkspaceAccess,
  WorkspaceRole,
} from "./types";

/** 未移行の有効な管理者は、既存権限を維持するためスーパー管理者として扱います。 */
export function resolveWorkspaceRole(role: unknown): WorkspaceRole | null {
  if (role === "admin" || role === "super-admin") {
    return role;
  }
  // 旧管理者のroleフィールドだけを移行対象にします。不正値は権限を与えません。
  return role === undefined ? "super-admin" : null;
}

/** 大会は作成者だけが編集できます。旧大会はスーパー管理者のみ編集可能です。 */
export function canEditTournament(
  access: WorkspaceAccess,
  tournament: TournamentRecord,
): boolean {
  const isSuperAdmin = access.role === "super-admin";
  const isCreator = !!tournament["created-by-uid"]
    && tournament["created-by-uid"] === access.uid;
  return isSuperAdmin || isCreator;
}

/** 選手マスターも作成者単位で管理します。参加するだけでは編集権を得ません。 */
export function canEditPlayer(
  access: WorkspaceAccess,
  player: PlayerRecord,
): boolean {
  const isSuperAdmin = access.role === "super-admin";
  const isCreator = !!player["created-by-uid"]
    && player["created-by-uid"] === access.uid;
  return isSuperAdmin || isCreator;
}

/** サイト全体の公開・選手全体の管理はスーパー管理者に限定します。 */
export function canManageGlobalData(access: WorkspaceAccess): boolean {
  return access.role === "super-admin";
}
