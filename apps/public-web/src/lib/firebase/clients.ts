import { getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from "firebase/app";
import { initializeAppCheck, ReCaptchaV3Provider, type AppCheck } from "firebase/app-check";
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";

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
  if (Object.values(requiredConfig).some((value) => !value)) {
    throw new Error("Firebaseの接続設定がまだ完了していません。");
  }
  const measurementId = import.meta.env.VITE_FIREBASE_MEASUREMENT_ID;
  return { ...requiredConfig, ...(measurementId ? { measurementId } : {}) };
}

export function getFirebaseClients(): FirebaseClients {
  if (clients) {
    return clients;
  }
  const existingApp = getApps().find((app) => app.name === "[DEFAULT]");
  const app = existingApp ?? initializeApp(readFirebaseConfig());
  const auth = getAuth(app);
  const database = getFirestore(app);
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
