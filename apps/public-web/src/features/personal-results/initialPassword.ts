import { createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from "firebase/auth";
import type { UserCredential } from "firebase/auth";
import {
  collection,
  doc,
  getDocsFromServer,
  query,
  runTransaction,
  where,
} from "firebase/firestore";
import {
  getFirebaseClients,
  userIdToEmail,
} from "../../lib/firebase";
import { planInitialPasswordLinks } from "./initialPasswordLinkPlan";
import { isParallelStaticPreview } from "@shared/staticPreview";

const MIN_PASSWORD_LENGTH = 6;

function firebaseErrorCode(error: unknown): string {
  if (typeof error !== "object" || !error || !("code" in error)) {
    return "";
  }
  return String(error.code);
}

/**
 * 初回パスワード設定または同じパスワードによる設定の再試行を行います。
 * Firebase AuthのUIDを維持し、未紐付け選手と新規accountsだけを確定します。
 */
export async function setInitialPasswordForLoginId(
  loginId: string,
  password: string,
): Promise<UserCredential> {
  // 並行稼働中は新サイトから共有Auth・Firestoreを変更しません。
  if (isParallelStaticPreview(import.meta.env.VITE_STATIC_PERSONAL_API_BASE_URL, import.meta.env.VITE_STATIC_PLAYER_AUTH_ENABLED)) {
    throw new Error("初回パスワード設定は正式サイトで行ってください。");
  }
  const normalizedLoginId = loginId.trim();
  if (!normalizedLoginId) {
    throw new Error("ログインIDを入力してください。");
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`パスワードは${MIN_PASSWORD_LENGTH}文字以上で入力してください。`);
  }

  const { auth, database } = getFirebaseClients();
  const email = userIdToEmail(normalizedLoginId);
  let credential: UserCredential;

  // Auth発行済みの場合は、同じパスワードで既存UIDの所有者であることを確認します。
  try {
    credential = await createUserWithEmailAndPassword(auth, email, password);
  } catch (caughtError) {
    if (firebaseErrorCode(caughtError) !== "auth/email-already-in-use") {
      throw caughtError;
    }
    try {
      credential = await signInWithEmailAndPassword(auth, email, password);
    } catch {
      throw new Error("パスワード設定済みの場合は、設定したパスワードを入力してください。");
    }
  }

  try {
    // キャッシュを使わず、同じログインIDの選手を取得します。
    const snapshot = await getDocsFromServer(query(
      collection(database, "players"),
      where("login-id", "==", normalizedLoginId),
    ));
    const accountRef = doc(database, "accounts", credential.user.uid);
    const timestamp = new Date().toISOString();

    // 読み取った選手とアカウントを再照合し、競合時はトランザクションで再検証します。
    await runTransaction(database, async transaction => {
      const accountSnapshot = await transaction.get(accountRef);
      const playerSnapshots = await Promise.all(snapshot.docs.map(item => transaction.get(item.ref)));
      const plan = planInitialPasswordLinks({
        loginId: normalizedLoginId,
        uid: credential.user.uid,
        players: playerSnapshots.map(item => ({ id: item.id, data: item.data() })),
        account: accountSnapshot.data(),
        timestamp,
      });

      for (const playerId of plan.playerIdsToLink) {
        transaction.update(doc(database, "players", playerId), {
          "firebase-uid": credential.user.uid,
          "updated-at": timestamp,
        });
      }
      if (plan.accountToCreate) {
        transaction.set(accountRef, plan.accountToCreate);
      }
    });

    return credential;
  } catch (caughtError) {
    // 確定応答を失ってもUIDを削除しません。同じパスワードで安全に再試行できます。
    await signOut(auth).catch(() => undefined);
    const code = firebaseErrorCode(caughtError);
    const isRetryable = ["unavailable", "deadline-exceeded", "aborted", "unknown", "internal"].includes(code);
    if (isRetryable) throw new Error("初回設定の結果を確認できません。同じログインID・パスワードで再度初回設定を行ってください。");
    throw caughtError;
  }
}
