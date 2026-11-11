import { collection, doc, getDoc, getDocs, limit, query, where } from "firebase/firestore";
import { PRIVATE_DATA_KEY_DOCUMENT_ID } from "@shared/constants";
import type { AccountRecord, PlayerRecord, PrivateDataKeyDocument, WorkspaceRole } from "@shared/types";
import { resolveWorkspaceRole } from "@shared/access";
import { getFirebaseClients } from "./clients";

export async function loadPersonalAccount(firebaseUid: string): Promise<AccountRecord> {
  const { database } = getFirebaseClients();
  const snapshot = await getDoc(doc(database, "accounts", firebaseUid));
  if (!snapshot.exists()) {
    throw new Error("このアカウントには閲覧権限がありません。");
  }
  const account = snapshot.data() as AccountRecord;
  if (!account.enabled) {
    throw new Error("このアカウントは現在無効です。");
  }
  return account;
}

/**
 * 認証ユーザー自身の管理ロールだけを取得します。
 * Firestoreで権限がない場合は一般プレイヤーとして扱います。
 */
export async function loadPublicWorkspaceRole(
  firebaseUid: string,
): Promise<WorkspaceRole | null> {
  const { database } = getFirebaseClients();
  const snapshot = await getDoc(doc(database, "control-users", firebaseUid));
  if (!snapshot.exists() || !snapshot.data().enabled) {
    return null;
  }
  return resolveWorkspaceRole(snapshot.data().role);
}

/** 既存の管理者判定にも同じ認可情報を利用します。 */
export async function hasPublicControlAccess(firebaseUid: string): Promise<boolean> {
  return !!(await loadPublicWorkspaceRole(firebaseUid));
}

/** 管理者専用。Firestore Rulesの管理権限判定を通過した場合だけ全選手を取得します。 */
export async function loadAllPlayersForAdmin(): Promise<PlayerRecord[]> {
  const { database } = getFirebaseClients();
  const snapshot = await getDocs(collection(database, "players"));
  return snapshot.docs
    .map((item) => item.data() as PlayerRecord)
    .sort((left, right) => left["management-id"].localeCompare(right["management-id"]));
}

export async function loadLinkedPlayers(firebaseUid: string): Promise<PlayerRecord[]> {
  const { database } = getFirebaseClients();
  const snapshot = await getDocs(query(
    collection(database, "players"),
    where("firebase-uid", "==", firebaseUid),
  ));
  return snapshot.docs
    .map((item) => item.data() as PlayerRecord)
    .filter((player) => player["is-login-enabled"] !== false)
    .sort((left, right) => left["management-id"].localeCompare(right["management-id"]));
}

export async function loadPrivateDataKeys(): Promise<PrivateDataKeyDocument> {
  const { database } = getFirebaseClients();
  const snapshot = await getDoc(doc(database, "private-config", PRIVATE_DATA_KEY_DOCUMENT_ID));
  if (!snapshot.exists()) {
    throw new Error("非公開データ閲覧用の鍵がまだ準備されていません。");
  }
  return snapshot.data() as PrivateDataKeyDocument;
}
