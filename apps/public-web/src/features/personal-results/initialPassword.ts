import {
  createUserWithEmailAndPassword,
  deleteUser,
  signInWithEmailAndPassword,
  signOut,
  type UserCredential,
} from "firebase/auth";
import {
  collection,
  doc,
  getDocs,
  query,
  where,
  writeBatch,
} from "firebase/firestore";
import type { AccountRecord, PlayerRecord } from "@shared/types";
import {
  getFirebaseClients,
  userIdToEmail,
} from "../../lib/firebase";

const MIN_PASSWORD_LENGTH = 6;

function firebaseErrorCode(error: unknown): string {
  if (typeof error !== "object" || !error || !("code" in error)) {
    return "";
  }
  return String(error.code);
}

/**
 * ログインIDだけ発行済みのユーザーが、自分で初回パスワードを設定します。
 * 同じlogin-idを持つ有効なブレーダーは、同じFirebase UIDへまとめて紐付けます。
 */
export async function setInitialPasswordForLoginId(
  loginId: string,
  password: string,
): Promise<UserCredential> {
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
  let createdNewUser = false;

  try {
    credential = await createUserWithEmailAndPassword(auth, email, password);
    createdNewUser = true;
  } catch (caughtError) {
    if (firebaseErrorCode(caughtError) !== "auth/email-already-in-use") {
      throw caughtError;
    }

    try {
      credential = await signInWithEmailAndPassword(auth, email, password);
    } catch {
      throw new Error(
        "このログインIDはすでにパスワード設定済みです。通常ログインしてください。",
      );
    }
  }

  try {
    const snapshot = await getDocs(query(
      collection(database, "players"),
      where("login-id", "==", normalizedLoginId),
    ));
    const matchingPlayers = snapshot.docs
      .map((item) => ({
        ref: item.ref,
        player: item.data() as PlayerRecord,
      }))
      .filter(({ player }) => player["is-login-enabled"] !== false);

    if (!matchingPlayers.length) {
      throw new Error("このログインIDは初回パスワード設定の対象ではありません。");
    }

    const hasConflictingUid = matchingPlayers.some(({ player }) => {
      return !!player["firebase-uid"]
        && player["firebase-uid"] !== credential.user.uid;
    });
    if (hasConflictingUid) {
      throw new Error(
        "このログインIDは別のログインアカウントに紐付いています。運営へ確認してください。",
      );
    }

    const timestamp = new Date().toISOString();
    const batch = writeBatch(database);

    for (const { ref, player } of matchingPlayers) {
      if (player["firebase-uid"] === credential.user.uid) {
        continue;
      }
      batch.update(ref, {
        "firebase-uid": credential.user.uid,
        "updated-at": timestamp,
      });
    }

    const playerIds = matchingPlayers
      .map(({ player }) => player["management-id"])
      .sort();
    const account: AccountRecord = {
      "player-id": playerIds[0],
      enabled: true,
      "updated-at": timestamp,
    };
    batch.set(doc(database, "accounts", credential.user.uid), account);
    await batch.commit();

    return credential;
  } catch (caughtError) {
    if (createdNewUser) {
      await deleteUser(credential.user).catch(() => undefined);
    } else {
      await signOut(auth).catch(() => undefined);
    }
    throw caughtError;
  }
}