import {
  getApps,
  initializeApp,
  type FirebaseApp,
  type FirebaseOptions,
} from "firebase/app";
import {
  initializeAppCheck,
  ReCaptchaV3Provider,
  type AppCheck,
} from "firebase/app-check";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
  type User,
  type UserCredential,
} from "firebase/auth";
import {
  doc,
  getDoc,
  getFirestore,
  type Firestore,
} from "firebase/firestore";
import { PRIVATE_DATA_KEY_DOCUMENT_ID } from "@shared/constants";
import { userIdFromEmail, userIdToEmail } from "@shared/identity";
import type {
  AccountRecord,
  PrivateDataKeyDocument,
} from "@shared/types";

interface FirebaseClients {
  app: FirebaseApp;
  auth: Auth;
  database: Firestore;
  appCheck?: AppCheck;
}

let clients: FirebaseClients | undefined;

function readFirebaseConfig(): FirebaseOptions {
  const requiredConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  };
  const hasMissingValue = Object.values(requiredConfig).some((value) => !value);
  if (hasMissingValue) {
    throw new Error("Firebaseの接続設定がまだ完了していません。");
  }
  const measurementId = import.meta.env.VITE_FIREBASE_MEASUREMENT_ID;
  return {
    ...requiredConfig,
    ...(measurementId ? { measurementId } : {}),
  };
}

/** マイページは認証、本人のplayer-id確認、共通復号鍵の取得だけFirebaseを使います。 */
export function getFirebaseClients(): FirebaseClients {
  if (clients) {
    return clients;
  }
  const existingApp = getApps().find((app) => app.name === "[DEFAULT]");
  const app = existingApp ?? initializeApp(readFirebaseConfig());
  const auth = getAuth(app);
  const database = getFirestore(app);
  const siteKey = import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY;
  let appCheck: AppCheck | undefined;
  if (!!siteKey && typeof window !== "undefined") {
    appCheck = initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
  }
  clients = { app, auth, database, appCheck };
  return clients;
}

export { userIdFromEmail, userIdToEmail };

export function observePublicUser(listener: (user: User | null) => void): () => void {
  return onAuthStateChanged(getFirebaseClients().auth, listener);
}

export async function signInWithLoginId(userId: string, password: string): Promise<UserCredential> {
  return signInWithEmailAndPassword(getFirebaseClients().auth, userIdToEmail(userId), password);
}

export async function signOutCurrentUser(): Promise<void> {
  await signOut(getFirebaseClients().auth);
}

/** ログイン中UIDに紐づくplayer-idと有効状態を取得します。 */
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

/** 有効な登録ユーザーだけが読める月別private-data共通復号鍵を取得します。 */
export async function loadPrivateDataKeys(): Promise<PrivateDataKeyDocument> {
  const { database } = getFirebaseClients();
  const snapshot = await getDoc(doc(database, "private-config", PRIVATE_DATA_KEY_DOCUMENT_ID));
  if (!snapshot.exists()) {
    throw new Error("非公開データ閲覧用の鍵がまだ準備されていません。");
  }
  return snapshot.data() as PrivateDataKeyDocument;
}
