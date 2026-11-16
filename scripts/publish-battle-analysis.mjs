import { createCipheriv, createDecipheriv, createSign, createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

/**
 * Firestoreの詳細対戦投稿を、月別大会とは独立した暗号化JSONへ移行します。
 * prepare → Cloudflare R2公開 → verify → cleanup の4段階に分離します。
 * 公開済みJSONの確認に失敗した場合はFirestoreを一切削除しません。
 */
const COLLECTION = "battle-analysis-batches";
const SECRET_DOCUMENT = "private-config/private-data";
const DOCUMENTS_URL = `https://firestore.googleapis.com/v1/projects/${process.env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;
const PUBLIC_URL = process.env.BATTLE_ANALYSIS_PUBLIC_URL;
const OUTPUT_FILE = resolve(process.env.BATTLE_ANALYSIS_OUTPUT_FILE ?? "battle-analysis-output/batches.json");
const MANIFEST_FILE = resolve(process.env.BATTLE_ANALYSIS_MANIFEST_FILE ?? "battle-analysis-output/manifest.json");
const OAUTH_SCOPE = "https://www.googleapis.com/auth/datastore";
const PHASE = process.argv[2];

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`環境変数 ${name} を設定してください。`);
  }
  return value;
}

function toBase64Url(value) {
  return Buffer.from(value).toString("base64url");
}

/** サービスアカウントから有効期間の短いアクセストークンを発行します。 */
async function getAccessToken() {
  const serviceAccount = JSON.parse(requiredEnv("FIREBASE_SERVICE_ACCOUNT_JSON"));
  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = toBase64Url(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: OAUTH_SCOPE,
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3000,
  }));
  const input = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(input);
  signer.end();
  const assertion = `${input}.${signer.sign(serviceAccount.private_key, "base64url")}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!response.ok) {
    throw new Error(`認証トークンの取得に失敗しました (${response.status})。`);
  }
  const data = await response.json();
  return data.access_token;
}

/** Firestore REST APIの型付きデータを通常のJSONへ変換します。 */
function decodeValue(value) {
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("nullValue" in value) return null;
  if ("timestampValue" in value) return value.timestampValue;
  if ("arrayValue" in value) return (value.arrayValue.values ?? []).map(decodeValue);
  if ("mapValue" in value) return decodeFields(value.mapValue.fields ?? {});
  throw new Error("未対応のFirestoreフィールド型があります。");
}

function decodeFields(fields) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}

async function firestoreGet(path, token) {
  const response = await fetch(`${DOCUMENTS_URL}/${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new Error(`Firestoreの取得に失敗しました (${response.status}): ${path}`);
  }
  return response.json();
}

/** ページングによって投稿が増えても全件を取り出します。 */
async function loadFirestoreBatches(token) {
  const batches = [];
  let nextPageToken = "";
  do {
    const query = new URLSearchParams({ pageSize: "300" });
    if (nextPageToken) query.set("pageToken", nextPageToken);
    const response = await fetch(`${DOCUMENTS_URL}/${COLLECTION}?${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new Error(`Firestoreの投稿一覧を取得できません (${response.status})。`);
    }
    const data = await response.json();
    for (const document of data.documents ?? []) {
      const id = document.name.split("/").at(-1);
      const batch = { ...decodeFields(document.fields ?? {}), "batch-id": id };
      const hasValidEvents = Array.isArray(batch.events)
        && batch.events.length >= 50 && batch.events.length <= 500
        && batch.events.every((event) =>
          (event.side === "left" || event.side === "right")
          && ["spin", "over", "burst", "extreme"].includes(event.finish)
        );
      const hasBeys = Array.isArray(batch["left-bey"]?.parts)
        && Array.isArray(batch["right-bey"]?.parts);
      if (batch.version !== 1 || !batch["owner-id"] || !hasValidEvents || !hasBeys) {
        throw new Error(`検証不能な投稿が見つかりました: ${id}`);
      }
      batches.push(batch);
    }
    nextPageToken = data.nextPageToken ?? "";
  } while (nextPageToken);
  return batches;
}

function encryptArchive(data, keyId, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(secret, "base64"), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return {
    version: 1,
    "private-data": {
      "key-id": keyId,
      iv: iv.toString("base64"),
      ciphertext: Buffer.concat([body, cipher.getAuthTag()]).toString("base64"),
    },
  };
}

function decryptArchive(archive, key) {
  const payload = archive["private-data"];
  const encrypted = Buffer.from(payload.ciphertext, "base64");
  const body = encrypted.subarray(0, -16);
  const tag = encrypted.subarray(-16);
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64"), Buffer.from(payload.iv, "base64"));
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8"));
}

/** 以前公開した投稿は必ず読み込み、今回のFirestore投稿とID単位で統合します。 */
async function loadPublishedBatches(keys) {
  // CDNに残った古い404や古い公開版を誤って採用しないようクエリを更新します。
  const publishedUrl = new URL(requiredEnv("BATTLE_ANALYSIS_PUBLIC_URL"));
  publishedUrl.searchParams.set("cache-bust", String(Date.now()));
  const response = await fetch(publishedUrl, { cache: "no-store" });
  if (response.status === 404) {
    return [];
  }
  if (!response.ok) {
    throw new Error(`過去の公開JSONを取得できません (${response.status})。`);
  }
  const archive = await response.json();
  const keyId = archive?.["private-data"]?.["key-id"];
  const key = keys[keyId];
  if (!key) throw new Error(`公開JSONの復号鍵がありません: ${keyId}`);
  const data = decryptArchive(archive, key);
  if (!Array.isArray(data.batches)) throw new Error("公開JSONのbatchesが配列ではありません。");
  return data.batches;
}

function checksum(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/** 準備段階ではローカルの生成物以外を変更しません。 */
async function prepare() {
  requiredEnv("FIREBASE_PROJECT_ID");
  const token = await getAccessToken();
  const keyDocument = decodeFields((await firestoreGet(SECRET_DOCUMENT, token)).fields);
  const activeKey = keyDocument["active-key-id"];
  const secret = keyDocument.keys[activeKey];
  if (!secret) throw new Error("有効な暗号鍵がありません。");

  const [published, pending] = await Promise.all([
    loadPublishedBatches(keyDocument.keys),
    loadFirestoreBatches(token),
  ]);
  const byId = new Map();
  for (const batch of published) {
    const id = batch["batch-id"];
    if (!id) throw new Error("過去の公開JSONにbatch-idがありません。");
    byId.set(id, batch);
  }
  for (const batch of pending) byId.set(batch["batch-id"], batch);

  const archive = encryptArchive({ batches: Array.from(byId.values()) }, activeKey, secret);
  const output = JSON.stringify(archive) + "\n";
  const manifest = {
    "sha256": checksum(output),
    "pending-ids": pending.map((batch) => batch["batch-id"]),
    "batch-count": byId.size,
  };
  await mkdir(dirname(OUTPUT_FILE), { recursive: true });
  await writeFile(OUTPUT_FILE, output);
  await writeFile(MANIFEST_FILE, JSON.stringify(manifest, null, 2));
  console.log(`JSON生成完了: ${byId.size}バッチ（Firestore未公開 ${pending.length}バッチ）`);
}

/** Cloudflare配信の実体を読み、生成物との完全一致を検証します。 */
async function verifyPublished() {
  const expected = await readFile(OUTPUT_FILE);
  const response = await fetch(requiredEnv("BATTLE_ANALYSIS_PUBLIC_URL") + `?verify=${Date.now()}`, {
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`公開後の取得に失敗しました (${response.status})。`);
  const actual = Buffer.from(await response.arrayBuffer());
  if (checksum(actual) !== checksum(expected)) {
    throw new Error("Cloudflareの公開JSONと生成JSONのSHA-256が一致しません。Firestoreを保持します。");
  }
  console.log("公開JSONのSHA-256一致を確認しました。");
}

/** 公開検証成功後だけ対象IDを削除。途中失敗は次回同じIDで再試行できます。 */
async function cleanup() {
  await verifyPublished();
  const manifest = JSON.parse(await readFile(MANIFEST_FILE, "utf8"));
  if (checksum(await readFile(OUTPUT_FILE)) !== manifest.sha256) {
    throw new Error("公開対象マニフェストと生成JSONが一致しません。");
  }
  const token = await getAccessToken();
  for (const id of manifest["pending-ids"]) {
    const response = await fetch(`${DOCUMENTS_URL}/${COLLECTION}/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok && response.status !== 404) {
      throw new Error(`公開確認後のFirestore削除に失敗しました: ${id} (${response.status})。`);
    }
  }
  console.log(`公開確認済みの${manifest["pending-ids"].length}バッチをFirestoreから削除しました。`);
}

if (!["prepare", "verify", "cleanup"].includes(PHASE)) {
  throw new Error("使い方: node scripts/publish-battle-analysis.mjs prepare|verify|cleanup");
}
if (PHASE === "prepare") await prepare();
if (PHASE === "verify") await verifyPublished();
if (PHASE === "cleanup") await cleanup();
