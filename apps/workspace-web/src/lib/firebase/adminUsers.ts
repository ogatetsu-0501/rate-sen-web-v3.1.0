import { collection, doc, getDocs, setDoc, updateDoc } from "firebase/firestore";
import { resolveWorkspaceRole } from "@shared/access";
import { currentTimestamp } from "@shared/date";
import type { WorkspaceRole } from "@shared/types";
import { createOrRecoverAuthUser } from "./auth";
import { getWorkspaceFirebaseClients } from "./clients";

/** 管理者一覧に表示する最小限のアカウント情報です。 */
export interface AdminUserSummary {
  uid: string;
  "login-id": string;
  role: WorkspaceRole;
  enabled: boolean;
}

/** 一覧取得自体もFirestore Rulesでスーパー管理者に限定します。 */
export async function listAdminUsers(): Promise<AdminUserSummary[]> {
  const { database } = getWorkspaceFirebaseClients();
  const snapshot = await getDocs(collection(database, "control-users"));
  return snapshot.docs.map((item) => {
    const role = resolveWorkspaceRole(item.data().role);
    if (!role) {
      throw new Error(`管理者 ${item.id} の権限設定が不正です。`);
    }
    return {
      uid: item.id,
      "login-id": String(item.data()["login-id"] ?? ""),
      role,
      enabled: !!item.data().enabled,
    };
  }).sort((left, right) => left["login-id"].localeCompare(right["login-id"]));
}

/**
 * 初回だけFirebase Authenticationにアカウントを作成し、管理者権限を割り当てます。
 * パスワードはAuthだけで扱い、Firestoreには一切保存しません。
 */
export async function registerAdminUser(
  loginId: string,
  password: string,
  role: WorkspaceRole,
): Promise<void> {
  const firebaseUid = await createOrRecoverAuthUser(loginId, password);
  const { database } = getWorkspaceFirebaseClients();
  await setDoc(doc(database, "control-users", firebaseUid), {
    enabled: true,
    role,
    "login-id": loginId.trim(),
    "updated-at": currentTimestamp(),
  });
}

/** ロールや有効状態の変更は本人の操作をサーバー側のSecurity Rulesでも禁止します。 */
export async function updateAdminUser(
  uid: string,
  role: WorkspaceRole,
  enabled: boolean,
): Promise<void> {
  const { database } = getWorkspaceFirebaseClients();
  await updateDoc(doc(database, "control-users", uid), {
    role,
    enabled,
    "updated-at": currentTimestamp(),
  });
}
