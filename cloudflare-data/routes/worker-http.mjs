import { verifyFirebaseIdToken, assertWorkspaceAdmin } from "../auth/auth.mjs";
import { PublicationRequestError, PublicationConflictError, legacyWorkerErrorStatus } from "../publication/publication-errors.mjs";
import { CoordinatorError } from "../publication/static-publication-coordinator.mjs";

/** 認証・CORS・エラー応答を旧移行入口と通常運用入口で共有します。 */
export function corsHeaders(request, env) {
  const origin = request.headers.get("origin") ?? "";
  const allowedOrigins = (env.ALLOWED_ORIGINS ?? "").split(",").map((value) => value.trim());
  if (!origin || !allowedOrigins.includes(origin)) {
    return {};
  }
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "authorization,content-type",
    "vary": "Origin",
  };
}

/** 本文をUTF-8バイトで照合し、ルートごとの上限とエラー文言を維持します。 */
export async function readRequestTextWithLimit(request, maxBytes, tooLargeMessage) {
  const source = await request.text();
  if (exceedsUtf8Limit(source, maxBytes)) {
    throw new PublicationRequestError(tooLargeMessage, 413);
  }
  return source;
}

// request.text() の復号結果が基準。本文全体の再エンコード用配列は作らない。
function exceedsUtf8Limit(source, maxBytes) {
  // UTF-16 の各コード単位は UTF-8 で 1〜3 バイト相当。
  if (source.length > maxBytes) return true;
  if (source.length * 3 <= maxBytes) return false;

  const encoder = new TextEncoder();
  let bytes = 0;
  for (let start = 0; start < source.length;) {
    let end = Math.min(start + 16 * 1024, source.length);
    const last = source.charCodeAt(end - 1);
    // サロゲートペアを別々に変換すると置換文字 2 個分になってしまう。
    if (end < source.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
    bytes += encoder.encode(source.slice(start, end)).byteLength;
    if (bytes > maxBytes) return true;
    start = end;
  }
  return false;
}

export function respond(request, env, value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...corsHeaders(request, env),
    },
  });
}

/** 共通の署名検証。詳細対戦分析と管理者APIでは別々に権限確認します。 */
export async function authenticateUser(request, env) {
  const header = request.headers.get("authorization") ?? "";
  const matches = /^Bearer (\S+)$/.exec(header);
  if (!matches) {
    throw new Error("Firebase IDトークンが必要です。");
  }
  const token = matches[1];
  const uid = await verifyFirebaseIdToken(token, env.FIREBASE_PROJECT_ID);
  return { uid, token };
}

export async function authenticate(request, env) {
  const { uid, token } = await authenticateUser(request, env);
  const admin = await assertWorkspaceAdmin(token, env.FIREBASE_PROJECT_ID, uid);
  return { admin, token };
}

function workerErrorMessage(error, isSyntaxError) {
  if (isSyntaxError) return "JSONの形式が不正です。";
  if (error instanceof Error) return error.message;
  return "処理に失敗しました。";
}

export function respondWorkerError(request, env, error) {
  if (error instanceof PublicationConflictError) return respond(request, env, { error: error.message }, 409);
  if (error instanceof PublicationRequestError || error instanceof CoordinatorError) {
    return respond(request, env, { error: error.message }, error.status);
  }
  const isSyntaxError = error instanceof SyntaxError;
  const status = legacyWorkerErrorStatus(error);
  return respond(request, env, {
    error: workerErrorMessage(error, isSyntaxError),
  }, status);
}
