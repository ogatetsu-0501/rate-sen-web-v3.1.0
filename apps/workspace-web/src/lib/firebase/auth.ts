import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from "firebase/auth";
import { deleteApp, initializeApp } from "firebase/app";
import { doc, getDoc } from "firebase/firestore";
import { userIdToEmail } from "@shared/identity";
import { resolveWorkspaceRole } from "@shared/access";
import type { WorkspaceAccess } from "@shared/types";
import { getWorkspaceFirebaseClients, readWorkspaceFirebaseConfig } from "./clients";

export function observeWorkspaceUser(listener: (user: User | null) => void): () => void {
  return onAuthStateChanged(getWorkspaceFirebaseClients().auth, listener);
}

export async function signInWorkspace(userId: string, password: string): Promise<void> {
  await signInWithEmailAndPassword(
    getWorkspaceFirebaseClients().auth,
    userIdToEmail(userId),
    password,
  );
}

export async function signOutWorkspace(): Promise<void> {
  await signOut(getWorkspaceFirebaseClients().auth);
}

/** 認証済みUIDの有効な役割を取得します。未移行のenabledユーザーは従来権限を維持します。 */
export async function loadWorkspaceAccess(firebaseUid: string): Promise<WorkspaceAccess | null> {
  const { database } = getWorkspaceFirebaseClients();
  const snapshot = await getDoc(doc(database, "control-users", firebaseUid));
  if (!snapshot.exists() || !snapshot.data().enabled) {
    return null;
  }
  const role = resolveWorkspaceRole(snapshot.data().role);
  return role ? { uid: firebaseUid, role } : null;
}

/** 旧APIの呼び出し元も同じ権限判定を利用します。 */
export async function hasWorkspaceAccess(firebaseUid: string): Promise<boolean> {
  return !!(await loadWorkspaceAccess(firebaseUid));
}

export async function createOrRecoverAuthUser(loginId: string, password: string): Promise<string> {
  const appName = `account-creator-${crypto.randomUUID()}`;
  const creatorApp = initializeApp(readWorkspaceFirebaseConfig(), appName);
  const creatorAuth = getAuth(creatorApp);
  const email = userIdToEmail(loginId);

  try {
    try {
      const credential = await createUserWithEmailAndPassword(creatorAuth, email, password);
      return credential.user.uid;
    } catch (caughtError) {
      const code = typeof caughtError === "object" && caughtError && "code" in caughtError
        ? String(caughtError.code)
        : "";
      if (code !== "auth/email-already-in-use") {
        throw caughtError;
      }
      const credential = await signInWithEmailAndPassword(creatorAuth, email, password);
      return credential.user.uid;
    }
  } finally {
    await signOut(creatorAuth).catch(() => undefined);
    await deleteApp(creatorApp);
  }
}
