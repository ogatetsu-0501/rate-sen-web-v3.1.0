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

/**
 * 編集責任者を移管可能にし、共同管理者を複数指定します。
 * 作成者UIDは監査用として保存しますが、主担当が設定された大会では編集権の根拠にしません。
 */
export function canEditTournament(
  access: WorkspaceAccess,
  tournament: TournamentRecord,
): boolean {
  const isSuperAdmin = access.role === "super-admin";
  const ownerUid = tournament["owner-uid"] || tournament["created-by-uid"];
  const isOwner = !!ownerUid && ownerUid === access.uid;
  const isCoManager = !!tournament["manager-uids"]?.includes(access.uid);
  return isSuperAdmin || isOwner || isCoManager;
}

/** 主担当または共同管理者に含まれる公開大会だけを通常管理者の分析対象にします。 */
export function canManageTournamentByUid(
  administratorUid: string,
  tournament: Pick<TournamentRecord, "created-by-uid" | "owner-uid" | "manager-uids">,
): boolean {
  const ownerUid = tournament["owner-uid"] || tournament["created-by-uid"];
  const isOwner = !!ownerUid && ownerUid === administratorUid;
  const isCoManager = !!tournament["manager-uids"]?.includes(administratorUid);
  return isOwner || isCoManager;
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
