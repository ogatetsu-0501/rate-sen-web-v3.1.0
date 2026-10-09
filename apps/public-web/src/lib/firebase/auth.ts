import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
  type UserCredential,
} from "firebase/auth";
import { userIdToEmail } from "@shared/identity";
import { getFirebaseClients } from "./clients";

export function observePublicUser(listener: (user: User | null) => void): () => void {
  return onAuthStateChanged(getFirebaseClients().auth, listener);
}

export function signInWithLoginId(userId: string, password: string): Promise<UserCredential> {
  return signInWithEmailAndPassword(getFirebaseClients().auth, userIdToEmail(userId), password);
}

export async function signOutCurrentUser(): Promise<void> {
  await signOut(getFirebaseClients().auth);
}
