import { useCallback, useEffect, useState } from "react";
import type { TournamentRecord } from "@shared/types";
import { listAdminUsers, type AdminUserSummary } from "@workspace/lib/firebase/adminUsers";
import type { TournamentManagersUpdateInput } from "./types";

export function useTournamentManagers(
  isSuperAdmin: boolean,
  onUpdateManagers: ((input: TournamentManagersUpdateInput) => Promise<void>) | undefined,
  setError: (message: string) => void,
) {
  const [adminUsers, setAdminUsers] = useState<AdminUserSummary[]>([]);
  const [adminUsersError, setAdminUsersError] = useState("");
  const [editOwnerUid, setEditOwnerUid] = useState("");
  const [editManagerUids, setEditManagerUids] = useState<string[]>([]);

  /** 管理者一覧は本人のスーパー管理者権限をFirestore Rulesで確認して取得します。 */
  useEffect(() => {
    if (!isSuperAdmin || !onUpdateManagers) {
      return;
    }
    let cancelled = false;
    void listAdminUsers().then((users) => {
      if (!cancelled) {
        setAdminUsers(users);
        setAdminUsersError("");
      }
    }).catch((caughtError: unknown) => {
      if (!cancelled) {
        setAdminUsersError(caughtError instanceof Error
          ? caughtError.message
          : "管理者アカウントを読み込めませんでした。");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isSuperAdmin, onUpdateManagers]);

  const resetManagers = useCallback((tournament: TournamentRecord) => {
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
      setError(caughtError instanceof Error
        ? caughtError.message
        : "大会の管理者を変更できませんでした。");
    }
  }

  return {
    adminUsers, adminUsersError, editOwnerUid, editManagerUids,
    resetManagers, changeOwner, changeManager, saveManagers,
  };
}
