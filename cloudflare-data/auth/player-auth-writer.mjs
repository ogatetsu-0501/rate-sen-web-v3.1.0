import { verifyFirebaseIdTokenClaims } from "./auth.mjs";
import { PublicationRequestError } from "../publication/publication-errors.mjs";

const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const WRITER_DOMAIN = "@beyrate-worker.invalid";

function unavailable() {
  // Googleのエラー本文・URL・資格情報をレスポンスやログに露出させません。
  return new PublicationRequestError("認証専用アカウントを確認できません。運営設定を確認してください。", 503);
}

/**
 * 専用アカウントの署名済みトークンを検証します。
 * 初回発行CLIはクレーム付与前の所有確認だけrequireClaim=falseを使用します。
 */
export async function signInPlayerAuthWriter({ projectId, apiKey, uid, email, password }, fetcher = fetch, requireClaim = true) {
  // 選手のログインIDとは別ドメインの専用アカウントを使用します。
  const endpoint = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + encodeURIComponent(apiKey);
  const response = await fetcher(endpoint, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
    redirect: "error", cache: "no-store",
  });
  if (!response.ok) throw unavailable();
  const result = await response.json();
  const token = result?.idToken;
  if (typeof token !== "string" || !token || result.localId !== uid) throw unavailable();

  // 署名検証に成功したクレームだけを信頼します。
  const claims = await verifyFirebaseIdTokenClaims(token, projectId, fetcher);
  const validClaims = claims.sub === uid && claims.email === email && claims.email.endsWith(WRITER_DOMAIN)
    && claims.exp > Math.floor(Date.now() / 1000) + 60;
  const hasClaim = claims["player-auth-writer"] === true;
  const isWriter = validClaims && (!requireClaim || hasClaim);
  if (!isWriter) throw unavailable();
  return { token, claims };
}

/**
 * Worker専用Firebase Authユーザーで認証します。
 * 資格情報はWorker環境のみ。ユーザーのIDトークンへの代替、管理SDK鍵、トークンの永続保存は行いません。
 */
export async function readConfiguredWriterMode(env, fetcher = fetch) {
  const projectId = env.FIREBASE_PROJECT_ID;
  const apiKey = env.PLAYER_AUTH_WRITER_API_KEY;
  const uid = env.PLAYER_AUTH_WRITER_UID;
  const email = env.PLAYER_AUTH_WRITER_EMAIL;
  const password = env.PLAYER_AUTH_WRITER_PASSWORD;
  const validConfig = env.STATIC_MIGRATION_FREEZE === "true"
    && typeof projectId === "string" && ID.test(projectId)
    && typeof apiKey === "string" && !!apiKey.trim()
    && typeof uid === "string" && ID.test(uid)
    && typeof email === "string" && /^[a-z0-9._-]+@beyrate-worker\.invalid$/.test(email)
    && typeof password === "string" && password.length >= 32;
  if (!validConfig) throw unavailable();

  try {
    const { token } = await signInPlayerAuthWriter({ projectId, apiKey, uid, email, password }, fetcher);
    // Rules側の切替文書も照合します。未切替なら処理を開始しません。
    const root = "projects/" + projectId + "/databases/(default)/documents";
    const name = root + "/system-config/player-auth-mode";
    const modeResponse = await fetcher("https://firestore.googleapis.com/v1/" + name, {
      headers: { authorization: "Bearer " + token }, redirect: "error", cache: "no-store",
    });
    if (!modeResponse.ok) throw unavailable();
    const mode = await modeResponse.json();
    if (mode?.name !== name || mode.fields?.["writer-uid"]?.stringValue !== uid) throw unavailable();
    return { token, uid, fields: mode.fields };
  } catch {
    throw unavailable();
  }
}

/** 本人の切替文書の読取りと、認証原本の操作許可は別に判定します。 */
export async function loadPlayerAuthWriterToken(env, fetcher = fetch) {
  if (env.STATIC_PLAYER_AUTH_ENABLED !== "true") throw unavailable();
  const { token, fields } = await readConfiguredWriterMode(env, fetcher);
  if (fields.phase?.stringValue !== "active") throw unavailable();
  return token;
}
