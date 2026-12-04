import {
  collection,
  doc,
  getDocsFromServer,
  runTransaction,
  updateDoc,
} from "firebase/firestore";
import { resolveWorkspaceRole } from "@shared/access";
import { currentTimestamp } from "@shared/date";
import type { PlayerRecord, WorkspaceRole } from "@shared/types";
import { getWorkspaceFirebaseClients } from "./clients";
import { joinAdminAuthPlayers } from "@workspace/features/admin-users/adminAuthPlayers";

/** 管理者一覧には、発行元選手IDも合わせて保持します。 */
export interface AdminUserSummary {
  uid: string;
  "login-id": string;
  "player-id": string;
  role: WorkspaceRole;
  enabled: boolean;
}

/** Cloudflare版の管理者候補は、現在の認証原本と確定済み表示マスターから生成します。 */
export async function loadCurrentAdminPlayers(players: PlayerRecord[]): Promise<PlayerRecord[]> {
  const { database } = getWorkspaceFirebaseClients();
  const [links, accounts] = await Promise.all([
    getDocsFromServer(collection(database, "players")),
    getDocsFromServer(collection(database, "accounts")),
  ]);
  return joinAdminAuthPlayers({
    players,
    links: links.docs.map(item => ({ id: item.id, data: item.data() })),
    accounts: accounts.docs.map(item => ({ id: item.id, data: item.data() })),
  });
}

/** スーパー管理者だけが一覧を取得できます。 */
export async function listAdminUsers(): Promise<AdminUserSummary[]> {
  const { database } = getWorkspaceFirebaseClients();
  const snapshot = await getDocsFromServer(collection(database, "control-users"));
  return snapshot.docs.map((item) => {
    const role = resolveWorkspaceRole(item.data().role);
    if (!role) {
      throw new Error(`管理者 ${item.id} の権限設定が不正です。`);
    }
    return {
      uid: item.id,
      "login-id": String(item.data()["login-id"] ?? ""),
      "player-id": String(item.data()["player-id"] ?? ""),
      role,
      enabled: !!item.data().enabled,
    };
  }).sort((left, right) => left["login-id"].localeCompare(right["login-id"]));
}

/**
 * Firestoreで反映済みの選手にだけ、管理者ロールを付与します。
 * 新しいログインアカウントや初期パスワードは作成しません。
 * トランザクションで既存管理者への意図しない権限上書きを防ぎます。
 */
export async function grantAdminRoleToPlayer(
  player: PlayerRecord,
  role: WorkspaceRole,
): Promise<void> {
  const playerId = player["management-id"];
  const expectedUid = player["firebase-uid"];
  const loginId = player["login-id"].trim();
  const canGrant = !!playerId && !!expectedUid && !!loginId && !!player["is-login-enabled"];
  if (!canGrant) {
    throw new Error("ログイン可能でアカウント発行済みの選手を選択してください。");
  }

  const { database } = getWorkspaceFirebaseClients();
  const playerRef = doc(database, "players", playerId);
  const adminRef = doc(database, "control-users", expectedUid);
  const accountRef = doc(database, "accounts", expectedUid);

  await runTransaction(database, async (transaction) => {
    const [playerSnapshot, adminSnapshot, accountSnapshot] = await Promise.all([
      transaction.get(playerRef),
      transaction.get(adminRef),
      transaction.get(accountRef),
    ]);
    if (adminSnapshot.exists()) {
      throw new Error("このログインアカウントにはすでに管理者権限が設定されています。");
    }
    if (!playerSnapshot.exists()) {
      throw new Error("対象の選手がFirestoreに登録されていません。");
    }
    const committed = playerSnapshot.data();
    const isLinked = committed["management-id"] === playerId
      && committed["firebase-uid"] === expectedUid
      && committed["login-id"] === loginId
      && committed["is-login-enabled"] === true;
    const hasEnabledAccount = accountSnapshot.exists() && !!accountSnapshot.data().enabled;
    if (!isLinked || !hasEnabledAccount) {
      throw new Error("選手のログイン設定が現在のFirestoreと一致しません。選手画面で同期状態を確認してください。");
    }
    transaction.set(adminRef, {
      enabled: true,
      role,
      "player-id": playerId,
      "login-id": loginId,
      "updated-at": currentTimestamp(),
    });
  });
}

/** ロールと有効状態を変更します。既存の選手紐付けは保持します。 */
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
