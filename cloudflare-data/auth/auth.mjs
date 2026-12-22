import { PublicWorkerError } from "../publication/publication-errors.mjs";
/**
 * Firebase AuthenticationのIDトークンをRS256で検証します。
 * JWTのペイロードを読み取るだけで認証済みと扱ってはいけません。
 */
const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padding = "=".repeat((4 - normalized.length % 4) % 4);
  const decoded = atob(normalized + padding);
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
}

function decodeJson(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

/** Google公開鍵と署名を照合してから、発行元・対象プロジェクト・有効期限を検証します。 */
export async function verifyFirebaseIdTokenClaims(token, projectId, fetcher = fetch) {
  const segments = token.split(".");
  if (segments.length !== 3) {
    throw new PublicWorkerError("Firebase IDトークンの形式が不正です。");
  }
  const [encodedHeader, encodedPayload, encodedSignature] = segments;
  const header = decodeJson(encodedHeader);
  const claims = decodeJson(encodedPayload);
  const hasExpectedHeader = header.alg === "RS256" && typeof header.kid === "string";
  if (!hasExpectedHeader) {
    throw new PublicWorkerError("Firebase署名アルゴリズムが不正です。");
  }

  const response = await fetcher(FIREBASE_JWKS_URL);
  if (!response.ok) {
    throw new PublicWorkerError("Firebase公開鍵を取得できません。");
  }
  const jwks = await response.json();
  const jwk = jwks.keys?.find((candidate) => candidate.kid === header.kid);
  if (!jwk) {
    throw new PublicWorkerError("Firebase公開鍵が一致しません。");
  }
  const publicKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const source = new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`);
  const isVerified = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    decodeBase64Url(encodedSignature),
    source,
  );
  if (!isVerified) {
    throw new PublicWorkerError("Firebase IDトークンの署名が不正です。");
  }

  const now = Math.floor(Date.now() / 1000);
  const isValidClaims = claims.iss === `https://securetoken.google.com/${projectId}`
    && claims.aud === projectId
    && typeof claims.sub === "string"
    && !!claims.sub
    && claims.sub.length <= 128
    && typeof claims.exp === "number"
    && claims.exp > now
    && typeof claims.iat === "number"
    && claims.iat <= now
    && typeof claims.auth_time === "number"
    && claims.auth_time <= now;
  if (!isValidClaims) {
    throw new PublicWorkerError("Firebase IDトークンの発行元・有効期限が不正です。");
  }
  return claims;
}

/** 既存の認証呼び出しは従来どおりUIDだけを取得します。 */
export async function verifyFirebaseIdToken(token, projectId, fetcher = fetch) {
  return (await verifyFirebaseIdTokenClaims(token, projectId, fetcher)).sub;
}

/**
 * Firestore Security Rulesに従い、本人のcontrol-usersだけを参照します。
 * IDトークンを再利用するためサービスアカウントの秘密鍵は不要です。
 */
export async function assertWorkspaceAdmin(token, projectId, uid, fetcher = fetch) {
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/control-users/${encodeURIComponent(uid)}`;
  const response = await fetcher(endpoint, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new PublicWorkerError("管理者権限の読み取りに失敗しました。");
  }
  const document = await response.json();
  const fields = document.fields ?? {};
  const isEnabled = fields.enabled?.booleanValue === true;
  const role = fields.role?.stringValue;
  const hasAllowedRole = !role || role === "admin" || role === "super-admin";
  if (!isEnabled || !hasAllowedRole) {
    throw new PublicWorkerError("有効な管理者アカウントではありません。");
  }
  return { uid, role: role || "super-admin" };
}


/** 詳細対戦分析は管理者ではなく、有効な一般アカウントを含めて利用できます。 */
export async function assertEnabledAccount(token, projectId, uid, fetcher = fetch) {
  const endpoint = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(projectId)
    + "/databases/(default)/documents/accounts/" + encodeURIComponent(uid);
  const response = await fetcher(endpoint, { headers: { authorization: "Bearer " + token } });
  if (!response.ok || (await response.json()).fields?.enabled?.booleanValue !== true) {
    throw new PublicWorkerError("有効なアカウントではありません。");
  }
}
