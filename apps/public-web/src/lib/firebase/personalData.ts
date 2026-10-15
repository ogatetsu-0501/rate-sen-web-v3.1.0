import { collection, doc, getDoc, getDocs, limit, query, where } from "firebase/firestore";
import { PRIVATE_DATA_KEY_DOCUMENT_ID } from "@shared/constants";
import type { AccountRecord, PlayerRecord, PrivateDataKeyDocument } from "@shared/types";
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

export async function hasPublicControlAccess(_firebaseUid: string): Promise<boolean> {
  const { database } = getFirebaseClients();
  try {
    await getDocs(query(collection(database, "players"), limit(1)));
    return true;
  } catch (caughtError: unknown) {
    const code = typeof caughtError === "object"
      && caughtError !== null
      && "code" in caughtError
      ? (caughtError as { code?: unknown }).code
      : null;
    if (code === "permission-denied") {
      return false;
    }
    throw caughtError;
  }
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
