import { verifyFirebaseIdToken, assertWorkspaceAdmin } from "../auth/auth.mjs";
import { PublicWorkerError, PublicationRequestError, PublicationConflictError, legacyWorkerErrorStatus } from "../publication/publication-errors.mjs";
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

/** ストリームを順に復号し、既存のUTF-8上限を超えた時点で受信を中断します。 */
export async function readRequestTextWithLimit(request, maxBytes, tooLargeMessage) {
  if (request.bodyUsed) throw new TypeError("Request body already used");
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const parts = [];
  let bytes = 0;
  function append(text) {
    if (!text) return;
    bytes += encoder.encode(text).byteLength;
    if (bytes > maxBytes) throw new PublicationRequestError(tooLargeMessage, 413);
    parts.push(text);
  }
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // 大きな受信チャンクも小分けで処理。分割UTF-8・BOM・不正バイトは
      // request.text() と同じ TextDecoder の規則を保つ。
      for (let start = 0; start < value.byteLength; start += 16 * 1024) {
        append(decoder.decode(value.subarray(start, start + 16 * 1024), { stream: true }));
      }
    }
    append(decoder.decode());
    return parts.join("");
  } catch (error) {
    // キャンセル完了を待って応答が止まらないようにし、元のエラーを維持。
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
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
    throw new PublicWorkerError("Firebase IDトークンが必要です。");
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

// Workerと画面で共用する既存の資産検証は依存方向を維持するため、
// 共通モジュールの固定案内だけを許可する。任意の例外本文は許可しない。
const SHARED_ASSET_MESSAGES = new Set([
  "公開ファイルがありません。",
  "公開ファイルのパスまたは形式が不正です。",
  "公開ファイルが25MiBを超えています。",
  "保存済みアセット情報が不正です。",
  "アップロード対象のハッシュが不正です。",
  "保存済みアセットの内容が一致しません。",
  "暗号鍵が指定されていません。",
  "暗号鍵はAES-256用の32バイトが必要です。",
  "大会IDに使用できない文字が含まれています。",
]);

function workerErrorMessage(error, isSyntaxError) {
  if (isSyntaxError) return "JSONの形式が不正です。";
  if (error instanceof PublicWorkerError || (error instanceof Error && SHARED_ASSET_MESSAGES.has(error.message))) return error.message;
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
