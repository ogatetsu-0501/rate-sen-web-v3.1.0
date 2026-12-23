import { PublicWorkerError } from "../publication/publication-errors.mjs";
// このモジュールはプレビュー専用です。本番Worker名をリクエストから受け取りません。
const SCRIPT_NAME = "beyrate-data-preview";
const API_ROOT = "https://api.cloudflare.com/client/v4";
import { buildAssetManifest, readStoredAssetManifest } from "../../packages/shared/src/asset-manifest.mjs";
export { buildAssetManifest };

/** APIエラー本文やJWTを上位へ返さず、操作段階とHTTPステータスだけを報告します。 */
async function requestCloudflare(fetcher, url, options, operation) {
  const response = await fetcher(url, options);
  if (!response.ok) {
    throw new PublicWorkerError(operation + "に失敗しました (HTTP " + response.status + ")。");
  }
  const envelope = await response.json();
  if (!envelope.success || !envelope.result) {
    throw new PublicWorkerError(operation + "の応答が不正です。");
  }
  return { status: response.status, result: envelope.result };
}

/**
 * 全パスを登録したうえで、Cloudflareが要求したハッシュだけをアップロードします。
 * 完了JWTを取得するだけで、Workerバージョン作成・配信切替は行いません。
 * 完了JWTは呼び出し元のWorker内部だけで扱い、ブラウザやR2には返しません。
 */
export async function uploadPreviewAssets(config, files, fetcher = fetch, storedManifest) {
  // 旧R2候補と新Static Assets候補で送信処理を共通化します。
  const prepared = storedManifest
    ? readStoredAssetManifest(files, storedManifest)
    : await buildAssetManifest(files);
  return uploadPreparedPreviewAssets(config, prepared, fetcher);
}

/** 検証済みmanifestと遅延取得可能な本体を使い、要求された差分だけ送信します。 */
export async function uploadPreparedPreviewAssets(config, prepared, fetcher = fetch) {
  const accountId = config?.accountId;
  const apiToken = config?.apiToken;
  const hasAccount = typeof accountId === "string" && /^[a-f0-9]{32}$/i.test(accountId);
  if (!hasAccount || !apiToken) {
    throw new PublicWorkerError("Cloudflareプレビュー用の認証設定が不足しています。");
  }

  const { manifest } = prepared;
  const contents = prepared.contents ?? prepared;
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
    throw new PublicWorkerError("アップロードセッションの形式が不正です。");
  }

  // 送信対象がすべてmanifestにあることを最初に確認します。
  const requested = new Set();
  for (const bucket of session.buckets) {
    if (!Array.isArray(bucket) || !bucket.length) {
      throw new PublicWorkerError("アップロード対象が不正です。");
    }
    for (const hash of bucket) {
      if (!contents.has(hash) || requested.has(hash)) {
        throw new PublicWorkerError("アップロード対象のハッシュが不正です。");
      }
      requested.add(hash);
    }
  }

  // 差分がない場合、セッションのJWTが既に完了JWTです。
  let completionToken = session.buckets.length ? "" : session.jwt;
  for (const [index, bucket] of session.buckets.entries()) {
    const form = new FormData();
    for (const hash of bucket) {
      form.append(hash, new Blob([await contents.get(hash)], { type: "application/json" }), hash);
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
    throw new PublicWorkerError("静的ファイルのアップロード完了を確認できません。");
  }
  return { completionToken, fileCount: Object.keys(manifest).length, uploadedCount: requested.size };
}
