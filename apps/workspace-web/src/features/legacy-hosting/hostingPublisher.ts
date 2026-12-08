import { readWorkspaceConnection } from "@workspace/lib/workspaceConnection";
import { toArrayBuffer } from "@shared/crypto";
import type { StaticDataFiles } from "@shared/types";

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (config?: { prompt?: string }) => void;
}

interface GoogleOAuth2Api {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    callback: (response: GoogleTokenResponse) => void;
    error_callback?: (error: unknown) => void;
  }) => GoogleTokenClient;
}

declare global {
  interface Window {
    google?: { accounts: { oauth2: GoogleOAuth2Api } };
  }
}

interface PreparedFile {
  path: string;
  hash: string;
  gzip: Uint8Array;
}

const HOSTING_API_BASE = "https://firebasehosting.googleapis.com/v1beta1";
const HOSTING_SCOPE = "https://www.googleapis.com/auth/firebase.hosting";
const GOOGLE_IDENTITY_SCRIPT = "https://accounts.google.com/gsi/client";

function requiredPublishConfig(): { siteId: string; oauthClientId: string } {
  // 現行経路が設定されていれば、旧Hostingへの認可・書き込みを開始しません。
  if (readWorkspaceConnection().mode !== "legacy-hosting") {
    throw new Error("Cloudflare接続中は旧Hostingへ公開できません。");
  }
  const siteId = import.meta.env.VITE_DATA_HOSTING_SITE_ID?.trim() ?? "";
  const oauthClientId = import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID?.trim() ?? "";
  if (!siteId || !oauthClientId) {
    throw new Error("VITE_DATA_HOSTING_SITE_ID と VITE_GOOGLE_OAUTH_CLIENT_ID を設定してください。");
  }
  return { siteId, oauthClientId };
}

async function loadGoogleIdentityScript(): Promise<void> {
  if (window.google?.accounts.oauth2) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GOOGLE_IDENTITY_SCRIPT}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Google認可画面を読み込めませんでした。")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = GOOGLE_IDENTITY_SCRIPT;
    script.async = true;
    script.defer = true;
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener("error", () => reject(new Error("Google認可画面を読み込めませんでした。")), { once: true });
    document.head.append(script);
  });
}

/** ユーザー操作からGoogle OAuthの短時間アクセストークンを取得します。 */
export async function requestHostingAccessToken(): Promise<string> {
  const { oauthClientId } = requiredPublishConfig();
  await loadGoogleIdentityScript();
  const oauth2 = window.google?.accounts.oauth2;
  if (!oauth2) {
    throw new Error("Google OAuthを初期化できませんでした。");
  }
  return new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: oauthClientId,
      scope: HOSTING_SCOPE,
      callback: (response) => {
        if (response.access_token) {
          resolve(response.access_token);
          return;
        }
        reject(new Error(response.error_description ?? response.error ?? "Hostingの公開権限を取得できませんでした。"));
      },
      error_callback: () => reject(new Error("Googleの認可画面を完了できませんでした。")),
    });
    client.requestAccessToken({ prompt: "consent" });
  });
}

async function gzipBytes(content: string): Promise<Uint8Array> {
  const bytes = new TextEncoder().encode(content);
  const compressionStream = new CompressionStream("gzip");
  const compressedStream = new Blob([bytes]).stream().pipeThrough(compressionStream);
  return new Uint8Array(await new Response(compressedStream).arrayBuffer());
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", toArrayBuffer(bytes));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function prepareFiles(files: StaticDataFiles): Promise<PreparedFile[]> {
  const prepared: PreparedFile[] = [];
  for (const [path, content] of Object.entries(files)) {
    const gzip = await gzipBytes(content);
    prepared.push({ path, gzip, hash: await sha256Hex(gzip) });
  }
  return prepared;
}

async function hostingFetch<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
  if (!response.ok) {
    const message = await response.text();
    throw new Error(`Hosting API ${response.status}: ${message}`);
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

/** データ専用Firebase Hostingへ全静的JSONを1つの新Versionとして公開します。 */
export async function deployStaticDataToHosting(
  files: StaticDataFiles,
  accessToken: string,
  onProgress?: (message: string) => void,
): Promise<void> {
  const { siteId } = requiredPublishConfig();
  onProgress?.("JSONを圧縮・ハッシュ計算しています…");
  const preparedFiles = await prepareFiles(files);

  onProgress?.("Hostingの新しいVersionを作成しています…");
  const version = await hostingFetch<{ name: string }>(
    `${HOSTING_API_BASE}/sites/${encodeURIComponent(siteId)}/versions`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({
        config: {
          headers: [{
            glob: "**/*.json",
            headers: {
              "Cache-Control": "public,max-age=60",
              "Access-Control-Allow-Origin": "*",
            },
          }],
        },
      }),
    },
  );
  const versionId = version.name.split("/").at(-1);
  if (!versionId) {
    throw new Error("Hosting Version IDを取得できませんでした。");
  }

  const requiredHashes = new Set<string>();
  let uploadUrl = "";
  for (let offset = 0; offset < preparedFiles.length; offset += 1000) {
    const batch = preparedFiles.slice(offset, offset + 1000);
    const populate = await hostingFetch<{
      uploadRequiredHashes?: string[];
      uploadUrl: string;
    }>(
      `${HOSTING_API_BASE}/sites/${encodeURIComponent(siteId)}/versions/${encodeURIComponent(versionId)}:populateFiles`,
      accessToken,
      {
        method: "POST",
        body: JSON.stringify({
          files: Object.fromEntries(batch.map((file) => [file.path, file.hash])),
        }),
      },
    );
    uploadUrl = populate.uploadUrl;
    for (const hash of populate.uploadRequiredHashes ?? []) {
      requiredHashes.add(hash);
    }
  }

  const filesByHash = new Map(preparedFiles.map((file) => [file.hash, file]));
  let uploadedCount = 0;
  for (const hash of requiredHashes) {
    const file = filesByHash.get(hash);
    if (!file) {
      throw new Error(`アップロード対象 ${hash} の内容が見つかりません。`);
    }
    onProgress?.(`変更ファイルをアップロード中 ${uploadedCount + 1}/${requiredHashes.size}`);
    const response = await fetch(`${uploadUrl}/${hash}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/octet-stream",
      },
      body: new Uint8Array(file.gzip).buffer,
    });
    if (!response.ok) {
      throw new Error(`Hostingファイルアップロードに失敗しました (${response.status})。`);
    }
    uploadedCount += 1;
  }

  onProgress?.("Versionを確定しています…");
  await hostingFetch(
    `${HOSTING_API_BASE}/sites/${encodeURIComponent(siteId)}/versions/${encodeURIComponent(versionId)}?update_mask=status`,
    accessToken,
    { method: "PATCH", body: JSON.stringify({ status: "FINALIZED" }) },
  );

  onProgress?.("公開Versionへ切り替えています…");
  await hostingFetch(
    `${HOSTING_API_BASE}/sites/${encodeURIComponent(siteId)}/releases?versionName=${encodeURIComponent(version.name)}`,
    accessToken,
    { method: "POST" },
  );
}
