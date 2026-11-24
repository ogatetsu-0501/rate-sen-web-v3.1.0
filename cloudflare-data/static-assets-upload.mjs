// このモジュールはプレビュー専用です。本番Worker名をリクエストから受け取りません。
const SCRIPT_NAME = "beyrate-data-preview";
const API_ROOT = "https://api.cloudflare.com/client/v4";
const MAX_ASSET_BYTES = 25 * 1024 * 1024;
const HEALTH_PATH = "/data/health.json";
const HEALTH_CONTENT = '{"status":"preview","schema-version":1,"note":"synthetic-assets-only"}\n';
const DATA_PATH = /^\/data\/(?:players|parts|notices|rating-state|statistics|tournaments\/index|tournaments\/\d{4}-\d{2}\/[a-zA-Z0-9_-]{1,128})\.json$/;

/** UTF-8のバイト列を、Workersでも利用できる標準APIでBase64に変換します。 */
function toBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

/** Cloudflareの公式例と同じ、Base64内容＋拡張子から32桁のハッシュを生成します。 */
export async function buildAssetManifest(files) {
  const manifest = {};
  const contents = new Map();
  const entries = Object.entries(files ?? {});
  if (!entries.length) {
    throw new Error("公開ファイルがありません。");
  }

  // _headers等の設定ファイルやR2原本を公開ファイルとしてアップロードさせません。
  for (const [path, content] of [...entries, [HEALTH_PATH, HEALTH_CONTENT]]) {
    const isHealth = path === HEALTH_PATH && content === HEALTH_CONTENT;
    const isValidPath = DATA_PATH.test(path) || isHealth;
    if (!isValidPath || typeof content !== "string") {
      throw new Error("公開ファイルのパスまたは形式が不正です。");
    }
    JSON.parse(content);
    const bytes = new TextEncoder().encode(content);
    if (bytes.byteLength > MAX_ASSET_BYTES) {
      throw new Error("公開ファイルが25MiBを超えています。");
    }
    const base64 = toBase64(bytes);
    const source = new TextEncoder().encode(base64 + "json");
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", source));
    const hash = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("").slice(0, 32);
    manifest[path] = { hash, size: bytes.byteLength };
    contents.set(hash, base64);
  }
  return { manifest, contents };
}

/** APIエラー本文やJWTを上位へ返さず、操作段階とHTTPステータスだけを報告します。 */
async function requestCloudflare(fetcher, url, options, operation) {
  const response = await fetcher(url, options);
  if (!response.ok) {
    throw new Error(operation + "に失敗しました (HTTP " + response.status + ")。");
  }
  const envelope = await response.json();
  if (!envelope.success || !envelope.result) {
    throw new Error(operation + "の応答が不正です。");
  }
  return { status: response.status, result: envelope.result };
}

/**
 * 全パスを登録したうえで、Cloudflareが要求したハッシュだけをアップロードします。
 * 完了JWTを取得するだけで、Workerバージョン作成・配信切替は行いません。
 * 完了JWTは呼び出し元のWorker内部だけで扱い、ブラウザやR2には返しません。
 */
export async function uploadPreviewAssets(config, files, fetcher = fetch) {
  const accountId = config?.accountId;
  const apiToken = config?.apiToken;
  const hasAccount = typeof accountId === "string" && /^[a-f0-9]{32}$/i.test(accountId);
  if (!hasAccount || !apiToken) {
    throw new Error("Cloudflareプレビュー用の認証設定が不足しています。");
  }

  const { manifest, contents } = await buildAssetManifest(files);
  const accountUrl = API_ROOT + "/accounts/" + accountId;
  const sessionUrl = accountUrl + "/workers/scripts/" + SCRIPT_NAME + "/assets-upload-session";
  const { result: session } = await requestCloudflare(fetcher, sessionUrl, {
    method: "POST",
    headers: { authorization: "Bearer " + apiToken, "content-type": "application/json" },
    body: JSON.stringify({ manifest }),
  }, "アップロードセッション作成");

  const hasValidSession = typeof session.jwt === "string" && !!session.jwt
    && Array.isArray(session.buckets);
  if (!hasValidSession) {
    throw new Error("アップロードセッションの形式が不正です。");
  }

  // 送信対象がすべてmanifestにあることを最初に確認します。
  const requested = new Set();
  for (const bucket of session.buckets) {
    if (!Array.isArray(bucket) || !bucket.length) {
      throw new Error("アップロード対象が不正です。");
    }
    for (const hash of bucket) {
      if (!contents.has(hash) || requested.has(hash)) {
        throw new Error("アップロード対象のハッシュが不正です。");
      }
      requested.add(hash);
    }
  }

  // 差分がない場合、セッションのJWTが既に完了JWTです。
  let completionToken = session.buckets.length ? "" : session.jwt;
  for (const [index, bucket] of session.buckets.entries()) {
    const form = new FormData();
    for (const hash of bucket) {
      form.append(hash, new Blob([contents.get(hash)], { type: "application/json" }), hash);
    }
    const { status, result } = await requestCloudflare(fetcher,
      accountUrl + "/workers/assets/upload?base64=true", {
        method: "POST",
        headers: { authorization: "Bearer " + session.jwt },
        body: form,
      }, "静的ファイルアップロード");
    const isLast = index === session.buckets.length - 1;
    if (status === 201 && isLast && typeof result.jwt === "string") {
      completionToken = result.jwt;
    }
  }
  if (!completionToken) {
    throw new Error("静的ファイルのアップロード完了を確認できません。");
  }
  return { completionToken, fileCount: Object.keys(manifest).length, uploadedCount: requested.size };
}
