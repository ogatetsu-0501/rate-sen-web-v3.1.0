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

export async function hasWorkspaceAccess(firebaseUid: string): Promise<boolean> {
  const { database } = getWorkspaceFirebaseClients();
  const snapshot = await getDoc(doc(database, "control-users", firebaseUid));
  return snapshot.exists() && !!snapshot.data().enabled;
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
