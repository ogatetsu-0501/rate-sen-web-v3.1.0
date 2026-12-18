import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TournamentRecord } from "@shared/types";
import type { AdminUserSummary } from "@workspace/features/admin-users/types";
import { listAdminUsers } from "@workspace/lib/firebase/adminUsers";
import { formErrorMessage } from "@shared/formErrorMessage";
import type { TournamentManagersUpdateInput } from "./types";

const EMPTY_ADMIN_USERS: AdminUserSummary[] = [];
type AdminListRequest = { canRead: true };
type AdminListResult =
  | { request: AdminListRequest; status: "ready"; users: AdminUserSummary[] }
  | { request: AdminListRequest; status: "failed"; error: string };

export function useTournamentManagers(
  isSuperAdmin: boolean,
  onUpdateManagers: ((input: TournamentManagersUpdateInput) => Promise<void>) | undefined,
  setError: (message: string) => void,
  viewScope?: string,
) {
  const [adminListResult, setAdminListResult] = useState<AdminListResult | null>(null);
  const [editOwnerUid, setEditOwnerUid] = useState("");
  const [editManagerUids, setEditManagerUids] = useState<string[]>([]);

  const selectedManagerTournament = useRef<string | null>(null);
  const saveGeneration = useRef(0);
  const canReadManagers = isSuperAdmin && !!onUpdateManagers;
  const adminListRequest = useMemo<AdminListRequest | null>(
    () => canReadManagers ? { canRead: true } : null, [canReadManagers],
  );
  const adminList = adminListResult?.request === adminListRequest ? adminListResult : null;
  const adminUsers = adminList?.status === "ready" ? adminList.users : EMPTY_ADMIN_USERS;
  const adminUsersError = adminList?.status === "failed" ? adminList.error : "";
  useLayoutEffect(() => () => {
    saveGeneration.current += 1;
  }, [canReadManagers, viewScope]);

  /** 一覧の読取は表示可否の変更で行い、保存関数の作り直しでは繰り返しません。 */
  useEffect(() => {
    setAdminListResult(null);
    if (!adminListRequest) return;
    let isCancelled = false;
    void listAdminUsers().then(users => {
      if (!isCancelled) setAdminListResult({ request: adminListRequest, status: "ready", users });
    }).catch((caughtError: unknown) => {
      if (!isCancelled) setAdminListResult({
        request: adminListRequest, status: "failed",
        error: formErrorMessage(caughtError, "管理者アカウントを読み込めませんでした。"),
      });
    });
    return () => { isCancelled = true; };
  }, [adminListRequest]);

  const resetManagers = useCallback((tournament: TournamentRecord) => {
    const id = tournament["tournament-id"];
    if (selectedManagerTournament.current !== id) {
      selectedManagerTournament.current = id;
      saveGeneration.current += 1;
    }
    setEditOwnerUid(tournament["owner-uid"] || tournament["created-by-uid"] || "");
    setEditManagerUids(tournament["manager-uids"] ?? []);
  }, []);

  function changeOwner(uid: string) {
    setEditOwnerUid(uid);
    setEditManagerUids((current) => current.filter((managerUid) => managerUid !== uid));
  }

  function changeManager(uid: string, checked: boolean) {
    setEditManagerUids((current) => checked
      ? [...current, uid]
      : current.filter((managerUid) => managerUid !== uid));
  }

  /** 大会の進行情報を変更せず、担当管理者の割り当てだけを更新します。 */
  async function saveManagers(tournamentId: string | undefined): Promise<void> {
    if (tournamentId === undefined || !isSuperAdmin || !onUpdateManagers) {
      return;
    }
    const generation = ++saveGeneration.current;
    setError("");
    const activeUids = new Set(adminUsers.filter((user) => user.enabled).map((user) => user.uid));
    const isValidOwner = activeUids.has(editOwnerUid);
    const hasInvalidCoManager = editManagerUids.some((uid) => !activeUids.has(uid));
    if (!isValidOwner || hasInvalidCoManager) {
      setError("主担当・共同管理者は有効な管理者アカウントから選択してください。");
      return;
    }
    try {
      await onUpdateManagers({
        "tournament-id": tournamentId,
        "owner-uid": editOwnerUid,
        "manager-uids": editManagerUids.filter((uid) => uid !== editOwnerUid),
      });
    } catch (caughtError) {
      // 保存側の成否は変えず、今開いている大会の画面にだけ失敗を出す。
      if (saveGeneration.current !== generation) return;
      setError(formErrorMessage(caughtError, "大会の管理者を変更できませんでした。"));
    }
  }

  return {
    adminUsers, adminUsersError, editOwnerUid, editManagerUids,
    resetManagers, changeOwner, changeManager, saveManagers,
  };
}
