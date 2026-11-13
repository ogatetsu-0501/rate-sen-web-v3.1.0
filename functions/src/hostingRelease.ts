import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { GoogleAuth } from "google-auth-library";
import type { StaticDataFiles } from "@shared/types";

const HOSTING_API_BASE = "https://firebasehosting.googleapis.com/v1beta1";
const HOSTING_SCOPE = "https://www.googleapis.com/auth/firebase.hosting";

interface PreparedFile {
  path: string;
  hash: string;
  body: Buffer;
}

interface HostingVersion {
  name: string;
}

interface HostingPopulate {
  uploadUrl: string;
  uploadRequiredHashes?: string[];
}

/** サーバーのサービスアカウントを使い、ブラウザへ書き込み用トークンを渡しません。 */
async function hostingAccessToken(): Promise<string> {
  const auth = new GoogleAuth({ scopes: [HOSTING_SCOPE] });
  const client = await auth.getClient();
  const result = await client.getAccessToken();
  if (!result.token) {
    throw new Error("Hosting用のサービスアカウント認証に失敗しました。");
  }
  return result.token;
}

/** HTTPエラーはAPIの応答も含めて例外化し、公開状態が不明なまま進まないようにします。 */
async function hostingFetch<T>(
  url: string,
  token: string,
  method: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    throw new Error(`Hosting API ${response.status}: ${await response.text()}`);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}

/** 既存Hostingクライアントと同じ圧縮・SHA-256形式で全ファイルを準備します。 */
function prepareFiles(files: StaticDataFiles): PreparedFile[] {
  return Object.entries(files).map(([path, content]) => {
    const body = gzipSync(Buffer.from(content, "utf8"));
    const hash = createHash("sha256").update(body).digest("hex");
    return { path, hash, body };
  });
}

/**
 * 新VersionのファイルをすべてアップロードしてFINALIZEDにします。
 * この関数だけでは公開URLは切り替わりません。
 */
export async function prepareHostingVersion(
  files: StaticDataFiles,
  siteId: string,
): Promise<HostingVersion> {
  if (!siteId) {
    throw new Error("DATA_HOSTING_SITE_ID が設定されていません。");
  }

  const token = await hostingAccessToken();
  const preparedFiles = prepareFiles(files);
  const version = await hostingFetch<HostingVersion>(
    `${HOSTING_API_BASE}/sites/${encodeURIComponent(siteId)}/versions`,
    token,
    "POST",
    {
      config: {
        headers: [{
          glob: "**/*.json",
          headers: {
            "Cache-Control": "public,max-age=60",
            "Access-Control-Allow-Origin": "*",
          },
        }],
      },
    },
  );
  const versionId = version.name.split("/").at(-1);
  if (!versionId) {
    throw new Error("新しいHosting Version IDを取得できませんでした。");
  }

  const fileByHash = new Map(preparedFiles.map((file) => [file.hash, file]));
  const requiredHashes = new Set<string>();
  const uploadUrlByHash = new Map<string, string>();
  for (let offset = 0; offset < preparedFiles.length; offset += 1000) {
    const batch = preparedFiles.slice(offset, offset + 1000);
    const populated = await hostingFetch<HostingPopulate>(
      `${HOSTING_API_BASE}/sites/${encodeURIComponent(siteId)}/versions/${encodeURIComponent(versionId)}:populateFiles`,
      token,
      "POST",
      { files: Object.fromEntries(batch.map((file) => [file.path, file.hash])) },
    );
    if (!populated.uploadUrl) {
      throw new Error("Hostingアップロード先URLがありません。");
    }
    for (const hash of populated.uploadRequiredHashes ?? []) {
      requiredHashes.add(hash);
      uploadUrlByHash.set(hash, populated.uploadUrl);
    }
  }

  for (const hash of requiredHashes) {
    const file = fileByHash.get(hash);
    const uploadUrl = uploadUrlByHash.get(hash);
    if (!file || !uploadUrl) {
      throw new Error(`アップロード対象 ${hash} を解決できません。`);
    }
    const response = await fetch(`${uploadUrl}/${hash}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/octet-stream",
      },
      // fetchが受け付けるArrayBufferベースのバイト配列に変換します。
      body: new Uint8Array(file.body),
    });
    if (!response.ok) {
      throw new Error(`Hostingファイルをアップロードできません (${response.status})。`);
    }
  }

  await hostingFetch(
    `${HOSTING_API_BASE}/sites/${encodeURIComponent(siteId)}/versions/${encodeURIComponent(versionId)}?update_mask=status`,
    token,
    "PATCH",
    { status: "FINALIZED" },
  );
  return version;
}

/**
 * 完全に準備できたVersionだけを現在の公開Versionへ切り替えます。
 * Firebase Hostingの切替とFirestoreは同一トランザクションにならない点に注意してください。
 */
export async function activateHostingVersion(
  version: HostingVersion,
  siteId: string,
): Promise<void> {
  const token = await hostingAccessToken();
  await hostingFetch(
    `${HOSTING_API_BASE}/sites/${encodeURIComponent(siteId)}/releases?versionName=${encodeURIComponent(version.name)}`,
    token,
    "POST",
  );
}

/**
 * 現在のデータ専用Hostingサイトの公開中Versionを取得します。
 * 復旧用の照合処理は読み取り専用で、公開状態を変更しません。
 */
export async function currentHostingVersion(siteId: string): Promise<string> {
  const token = await hostingAccessToken();
  const response = await hostingFetch<{
    releases?: Array<{ version?: { name?: string } }>;
  }>(
    `${HOSTING_API_BASE}/sites/${encodeURIComponent(siteId)}/releases?pageSize=1`,
    token,
    "GET",
  );
  return response.releases?.at(0)?.version?.name ?? "";
}
