import {
  deleteApp,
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
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import {
  DEFAULT_PRIVATE_DATA_KEY_ID,
  PRIVATE_DATA_KEY_DOCUMENT_ID,
} from "@shared/constants";
import { generateAesKeyBase64 } from "@shared/crypto";
import { currentTimestamp } from "@shared/date";
import { userIdToEmail } from "@shared/identity";
import type {
  AccountRecord,
  PendingLoginCredential,
  PlayerRecord,
  PrivateDataKeyDocument,
} from "@shared/types";

interface WorkspaceFirebaseClients {
  app: FirebaseApp;
  auth: Auth;
  database: Firestore;
  appCheck?: AppCheck;
}

let clients: WorkspaceFirebaseClients | undefined;

function readFirebaseConfig(): FirebaseOptions {
  const config = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  };
  const hasMissingValue = Object.values(config).some((value) => !value);
  if (hasMissingValue) {
    throw new Error("接続設定を確認してください。");
  }
  return config;
}

/** 運営ログイン用Firebaseと、管理データ用Firestoreを初期化します。 */
export function getWorkspaceFirebaseClients(): WorkspaceFirebaseClients {
  if (clients) {
    return clients;
  }
  const existingApp = getApps().find((app) => app.name === "[DEFAULT]");
  const app = existingApp ?? initializeApp(readFirebaseConfig());
  const auth = getAuth(app);
  const database = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  });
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

/** Firestoreには管理者だけが扱う選手マスターとログイン紐付けだけを保存します。 */
export async function loadCommittedPlayers(): Promise<PlayerRecord[]> {
  const { database } = getWorkspaceFirebaseClients();
  const snapshot = await getDocs(collection(database, "players"));
  return snapshot.docs
    .map((item) => {
      const stored = item.data() as Record<string, unknown>;
      /*
       * v3.0.xの選手ドキュメントには user-id が残っているため、初回だけlogin-idへ読み替えます。
       * 3.1.0でFirestoreへ反映した後はlogin-idへ統一されます。
       */
      const isActive = stored["is-active"] !== false;
      const hasLoginEnabledField = typeof stored["is-login-enabled"] === "boolean";
      const isLoginEnabled = hasLoginEnabledField
        ? !!stored["is-login-enabled"]
        : isActive;
      return {
        "management-id": String(stored["management-id"] ?? ""),
        "player-name": String(stored["player-name"] ?? ""),
        "is-anonymous": !!stored["is-anonymous"],
        "login-id": String(stored["login-id"] ?? stored["user-id"] ?? ""),
        "firebase-uid": String(stored["firebase-uid"] ?? ""),
        "is-active": isActive,
        "is-rating-participant": stored["is-rating-participant"] !== false,
        "is-login-enabled": isLoginEnabled,
        "created-at": String(stored["created-at"] ?? currentTimestamp()),
        "updated-at": String(stored["updated-at"] ?? currentTimestamp()),
      } satisfies PlayerRecord;
    })
    .sort((left, right) => left["management-id"].localeCompare(right["management-id"]));
}

function credentialByPlayerId(
  credentials: PendingLoginCredential[],
): Map<string, PendingLoginCredential> {
  return new Map(credentials.map((credential) => [credential["player-id"], credential]));
}

async function createOrRecoverAuthUser(
  loginId: string,
  password: string,
): Promise<string> {
  const appName = `account-creator-${crypto.randomUUID()}`;
  const creatorApp = initializeApp(readFirebaseConfig(), appName);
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
      /*
       * 反映途中で通信が切れた場合、Authだけ作成済みになる可能性があります。
       * 同じID・パスワードで再実行されたときは、その既存UIDを再利用して復旧します。
       */
      const credential = await signInWithEmailAndPassword(creatorAuth, email, password);
      return credential.user.uid;
    }
  } finally {
    await signOut(creatorAuth).catch(() => undefined);
    await deleteApp(creatorApp);
  }
}

/**
 * 画面内でまとめた選手変更を「Firestoreに反映」操作の時だけ書き込みます。
 * ログインアカウント未発行の選手は、入力されたログインIDとパスワードから
 * Firebase Authを作成し、発行されたUIDをaccountsへ紐付けます。
 */
export async function applyPlayersToFirebase(
  players: PlayerRecord[],
  committedPlayers: PlayerRecord[],
  dirtyPlayerIds: string[],
  credentials: PendingLoginCredential[],
  protectedPlayerIds: Set<string>,
): Promise<PlayerRecord[]> {
  const { database } = getWorkspaceFirebaseClients();
  const committedById = new Map(
    committedPlayers.map((player) => [player["management-id"], player]),
  );
  const credentialsById = credentialByPlayerId(credentials);
  const dirtyIdSet = new Set(dirtyPlayerIds);
  const currentPlayerIds = new Set(players.map((player) => player["management-id"]));
  const deletedPlayers = committedPlayers.filter((player) => {
    return dirtyIdSet.has(player["management-id"])
      && !currentPlayerIds.has(player["management-id"]);
  });
  const timestamp = currentTimestamp();
  const updatedPlayers: PlayerRecord[] = [];

  for (const player of players) {
    if (!dirtyIdSet.has(player["management-id"])) {
      updatedPlayers.push(player);
      continue;
    }

    const committed = committedById.get(player["management-id"]);
    const loginIdChangedAfterIssue = !!committed?.["firebase-uid"]
      && committed["login-id"] !== player["login-id"];
    if (loginIdChangedAfterIssue) {
      throw new Error(`${player["player-name"]} のログインIDは発行後に変更できません。`);
    }

    let firebaseUid = player["firebase-uid"];
    const needsAuthAccount = !!player["login-id"] && !firebaseUid;
    if (needsAuthAccount) {
      const credential = credentialsById.get(player["management-id"]);
      const hasMatchingCredential = !!credential
        && credential["login-id"] === player["login-id"]
        && !!credential.password;
      if (!hasMatchingCredential) {
        throw new Error(`${player["player-name"]} のログイン用パスワードを入力してください。`);
      }
      firebaseUid = await createOrRecoverAuthUser(player["login-id"], credential.password);
    }

    updatedPlayers.push({
      ...player,
      "firebase-uid": firebaseUid,
      "updated-at": timestamp,
    });
  }

  const batch = writeBatch(database);

  /*
   * 過去大会参加者とAuth発行済み選手はUI側で削除禁止ですが、
   * Firestore反映側でも二重に検証し、誤った物理削除を防ぎます。
   */
  for (const player of deletedPlayers) {
    if (protectedPlayerIds.has(player["management-id"])) {
      throw new Error(`${player["player-name"]} は過去大会への参加履歴があるため削除できません。`);
    }
    if (!!player["firebase-uid"]) {
      throw new Error(`${player["player-name"]} はログインアカウント発行済みのため削除できません。`);
    }
    batch.delete(doc(database, "players", player["management-id"]));
  }

  for (const player of updatedPlayers) {
    if (!dirtyIdSet.has(player["management-id"])) {
      continue;
    }
    batch.set(doc(database, "players", player["management-id"]), player);
    if (!player["firebase-uid"]) {
      continue;
    }
    const account: AccountRecord = {
      "player-id": player["management-id"],
      enabled: player["is-login-enabled"],
      "updated-at": timestamp,
    };
    batch.set(doc(database, "accounts", player["firebase-uid"]), account);
  }
  await batch.commit();
  return updatedPlayers.sort((left, right) => {
    return left["management-id"].localeCompare(right["management-id"]);
  });
}

/** 月別のスコア・採用ベイを復号する共通鍵を取得し、未作成なら生成します。 */
export async function ensurePrivateDataKeyDocument(): Promise<PrivateDataKeyDocument> {
  const { database } = getWorkspaceFirebaseClients();
  const keyRef = doc(database, "private-config", PRIVATE_DATA_KEY_DOCUMENT_ID);
  const snapshot = await getDoc(keyRef);
  if (snapshot.exists()) {
    return snapshot.data() as PrivateDataKeyDocument;
  }
  const value: PrivateDataKeyDocument = {
    "active-key-id": DEFAULT_PRIVATE_DATA_KEY_ID,
    keys: { [DEFAULT_PRIVATE_DATA_KEY_ID]: await generateAesKeyBase64() },
    "updated-at": currentTimestamp(),
  };
  const batch = writeBatch(database);
  batch.set(keyRef, value);
  await batch.commit();
  return value;
}
