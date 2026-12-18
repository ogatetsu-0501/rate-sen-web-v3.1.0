import { getApps, initializeApp } from "firebase/app";
import type { FirebaseApp, FirebaseOptions } from "firebase/app";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";
import type { AppCheck } from "firebase/app-check";
import { getAuth } from "firebase/auth";
import type { Auth } from "firebase/auth";

interface FirebaseCoreClients {
  app: FirebaseApp;
  auth: Auth;
  appCheck?: AppCheck;
}

export class PublicFirebaseConfigurationError extends Error {}

let clients: FirebaseCoreClients | undefined;

function readFirebaseConfig(): FirebaseOptions {
  const requiredConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  };
  if (Object.values(requiredConfig).some((value) => !value)) {
    throw new PublicFirebaseConfigurationError("Firebaseの接続設定がまだ完了していません。");
  }
  const measurementId = import.meta.env.VITE_FIREBASE_MEASUREMENT_ID;
  return { ...requiredConfig, ...(measurementId ? { measurementId } : {}) };
}

export function getPublicFirebaseCore(): FirebaseCoreClients {
  if (clients) {
    return clients;
  }
  const existingApp = getApps().find((app) => app.name === "[DEFAULT]");
  const app = existingApp ?? initializeApp(readFirebaseConfig());
  const auth = getAuth(app);
  const siteKey = import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY;
  const appCheck = siteKey && typeof window !== "undefined"
    ? initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(siteKey),
        isTokenAutoRefreshEnabled: true,
      })
    : undefined;
  clients = { app, auth, appCheck };
  return clients;
}
