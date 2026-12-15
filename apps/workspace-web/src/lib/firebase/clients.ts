import { getApps, initializeApp } from "firebase/app";
import type { FirebaseApp, FirebaseOptions } from "firebase/app";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";
import type { AppCheck } from "firebase/app-check";
import { getAuth } from "firebase/auth";
import type { Auth } from "firebase/auth";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from "firebase/firestore";
import type { Firestore } from "firebase/firestore";

interface WorkspaceFirebaseClients {
  app: FirebaseApp;
  auth: Auth;
  database: Firestore;
  appCheck?: AppCheck;
}

let clients: WorkspaceFirebaseClients | undefined;

export function readWorkspaceFirebaseConfig(): FirebaseOptions {
  const config = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  };
  if (Object.values(config).some((value) => !value)) {
    throw new Error("接続設定を確認してください。");
  }
  return config;
}

export function getWorkspaceFirebaseClients(): WorkspaceFirebaseClients {
  if (clients) {
    return clients;
  }

  const existingApp = getApps().find((app) => app.name === "[DEFAULT]");
  const app = existingApp ?? initializeApp(readWorkspaceFirebaseConfig());
  const auth = getAuth(app);
  const database = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  });
  const siteKey = import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY;
  const appCheck = siteKey && typeof window !== "undefined"
    ? initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(siteKey),
        isTokenAutoRefreshEnabled: true,
      })
    : undefined;

  clients = { app, auth, database, appCheck };
  return clients;
}
