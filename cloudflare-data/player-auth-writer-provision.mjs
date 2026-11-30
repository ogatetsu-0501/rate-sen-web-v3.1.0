import { randomBytes } from "node:crypto";
import { signInPlayerAuthWriter } from "./player-auth-writer.mjs";

export const WRITER_PROJECT = "beyrate-prod";
export const WRITER_CREDENTIAL_CONTEXT = "beyrate-player-auth-writer-credentials-v1";
const PREFIX = "auth-writer-";
const DOMAIN = "@beyrate-worker.invalid";
const UID = /^auth-writer-[a-f0-9]{32}$/;
const PASSWORD = /^[A-Za-z0-9_-]{43}$/;
const CLAIM = "player-auth-writer";

/** 十分な乱数を用い、既存選手アカウントと別のUID・メールを発行します。 */
export function createWriterCredentials(apiKey) {
  const uid = PREFIX + randomBytes(16).toString("hex");
  const credentials = { version: 1, projectId: WRITER_PROJECT, uid, email: uid + DOMAIN,
    password: randomBytes(32).toString("base64url"), apiKey };
  validateWriterCredentials(credentials);
  return credentials;
}

export function validateWriterCredentials(value) {
  const valid = value?.version === 1 && Object.keys(value).length === 6 && value.projectId === WRITER_PROJECT
    && typeof value.uid === "string" && UID.test(value.uid) && value.email === value.uid + DOMAIN
    && typeof value.password === "string" && PASSWORD.test(value.password)
    && typeof value.apiKey === "string" && /^[A-Za-z0-9_-]{20,128}$/.test(value.apiKey);
  if (!valid) throw new Error("専用資格情報の形式が不正です。");
}

export function writerSecretValues(value) {
  validateWriterCredentials(value);
  return { PLAYER_AUTH_WRITER_UID: value.uid, PLAYER_AUTH_WRITER_EMAIL: value.email,
    PLAYER_AUTH_WRITER_PASSWORD: value.password, PLAYER_AUTH_WRITER_API_KEY: value.apiKey };
}

/** 指定UIDとメールの両方を確認し、他アカウントを再利用しません。 */
async function lookupWriter(auth, credentials) {
  const result = await auth.getUsers([{ uid: credentials.uid }, { email: credentials.email }]);
  if (!Array.isArray(result.users)) throw new Error("専用Auth照合に失敗しました。");
  if (!result.users.length) return null;
  if (result.users.length !== 1) throw new Error("専用AuthのUIDとメールが競合しています。");
  const user = result.users[0];
  if (user.uid !== credentials.uid || user.email !== credentials.email || user.disabled) {
    throw new Error("既存Authの所有者または状態が一致しません。");
  }
  const claims = user.customClaims ?? {};
  const keys = Object.keys(claims);
  if (keys.length && (keys.length !== 1 || claims[CLAIM] !== true)) throw new Error("既存クレームを上書きできません。");
  return user;
}

/**
 * prepareで暗号化保存済みの資格情報だけを使用します。
 * 再実行時は同じパスワードによる所有確認に成功した場合だけ、未設定のクレームを付与します。
 * パスワード・メール・UIDの変更、既存Authの削除、Firestoreへの書き込みは行いません。
 */
export async function provisionWriter(credentials, operations, action, fetcher = fetch) {
  validateWriterCredentials(credentials);
  if (!["provision", "verify"].includes(action)) throw new Error("操作が不正です。");
  await operations.assertIsolated(credentials.uid, action);
  let user = await lookupWriter(operations.auth, credentials);
  if (!user) {
    if (action === "verify") throw new Error("専用Authが未発行です。");
    // Auth作成後の応答喪失も、保存済みの同じ資格情報で再試行できます。
    await operations.auth.createUser({ uid: credentials.uid, email: credentials.email, password: credentials.password });
    user = await lookupWriter(operations.auth, credentials);
    if (!user) throw new Error("専用Authの作成結果を確認できません。");
  }
  const hasClaim = user.customClaims?.[CLAIM] === true;
  if (!hasClaim && action === "verify") throw new Error("専用クレームが未設定です。");
  // 既存アカウントでもパスワードで本人確認できない場合は、クレームを変更しません。
  await signInPlayerAuthWriter(credentials, fetcher, hasClaim);
  await operations.assertIsolated(credentials.uid, action);
  if (!hasClaim) {
    await operations.auth.setCustomUserClaims(credentials.uid, { [CLAIM]: true });
  }
  const confirmed = await lookupWriter(operations.auth, credentials);
  if (confirmed?.customClaims?.[CLAIM] !== true) throw new Error("専用クレームを確認できません。");
  await signInPlayerAuthWriter(credentials, fetcher);
  await operations.assertIsolated(credentials.uid, action);
  return { status: "verified", project: WRITER_PROJECT, "writer-uid": credentials.uid };
}
