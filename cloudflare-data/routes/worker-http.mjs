import { verifyFirebaseIdToken, assertWorkspaceAdmin } from "../auth/auth.mjs";
import { PublicationRequestError, PublicationConflictError } from "../publication/publication-errors.mjs";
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
  if (new TextEncoder().encode(source).byteLength > maxBytes) {
    throw new PublicationRequestError(tooLargeMessage, 413);
  }
  return source;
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
  const isValidationError = error instanceof Error && (
    /不足|確認|超え|存在/.test(error.message)
  );
  const status = isSyntaxError || isValidationError ? 400 : 401;
  return respond(request, env, {
    error: workerErrorMessage(error, isSyntaxError),
  }, status);
}
