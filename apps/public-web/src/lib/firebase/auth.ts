import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import type { User, UserCredential } from "firebase/auth";
import { userIdToEmail } from "@shared/identity";
import { getPublicFirebaseCore, PublicFirebaseConfigurationError } from "./coreClients";

export function observePublicUser(listener: (user: User | null) => void): () => void {
  try {
    return onAuthStateChanged(getPublicFirebaseCore().auth, listener);
  } catch (error) {
    if (error instanceof PublicFirebaseConfigurationError) throw error;
    throw new Error("ログイン機能を初期化できませんでした。");
  }
}

export function signInWithLoginId(userId: string, password: string): Promise<UserCredential> {
  return signInWithEmailAndPassword(getPublicFirebaseCore().auth, userIdToEmail(userId), password);
}

export async function signOutCurrentUser(): Promise<void> {
  await signOut(getPublicFirebaseCore().auth);
}
