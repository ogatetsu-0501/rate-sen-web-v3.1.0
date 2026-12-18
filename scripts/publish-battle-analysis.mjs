import { hasCanonicalSha256Hex } from "../packages/shared/src/sha256-hex-format.mjs";
import { createCipheriv, createDecipheriv, createHash, createSign, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * 詳細対戦分析のFirestore投稿を、暗号化したCloudflare R2 JSONへ移行します。
 *
 * prepare: 読込・検証・暗号化JSON生成のみ。Firestoreは変更しません。
 * verify : Workerの公開JSONと生成ファイルが一致することを確認します。
 * cleanup: 別の手動承認後だけ、公開済みで内容が完全一致する元文書を削除します。
 */
const COLLECTION = "battle-analysis-batches";
const SECRET_DOCUMENT = "private-config/private-data";
const OBJECT_FILE = resolve(process.env.BATTLE_ANALYSIS_OUTPUT_FILE ?? "battle-analysis-output/batches.json");
const MANIFEST_FILE = resolve(process.env.BATTLE_ANALYSIS_MANIFEST_FILE ?? "battle-analysis-output/manifest.json");
const OAUTH_SCOPE = "https://www.googleapis.com/auth/datastore";
const CLEANUP_CONFIRMATION = "DELETE_VERIFIED_BATTLE_ANALYSIS";
const FINISH_TYPES = ["spin", "over", "burst", "extreme"];
const SIDES = ["left", "right"];
const HTTP_TIMEOUT_MS = 30000;

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`環境変数 ${name} が必要です。`);
  }
  return value;
}

function firestoreUrl(path) {
  const projectId = requiredEnv("FIREBASE_PROJECT_ID");
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${path}`;
}

function base64Url(value) {
  return Buffer.from(value).toString("base64url");
}

/** 外部サービスから応答がない場合でも、無期限にGitHub Actionsを占有しません。 */
async function requestWithTimeout(url, options = {}) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
}

/** GitHub Secretsのサービスアカウントで短時間のOAuthトークンを発行します。 */
async function getAccessToken() {
  const account = JSON.parse(requiredEnv("FIREBASE_SERVICE_ACCOUNT_JSON"));
  if (!account.client_email || !account.private_key) {
    throw new Error("サービスアカウントJSONに必要な項目がありません。");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(JSON.stringify({
    iss: account.client_email,
    scope: OAUTH_SCOPE,
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3000,
  }));
  const unsigned = `${header}.${claims}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  const assertion = `${unsigned}.${signer.sign(account.private_key, "base64url")}`;

  const response = await requestWithTimeout("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!response.ok) {
    throw new Error(`Google OAuth認証に失敗しました（HTTP ${response.status}）。`);
  }
  const token = await response.json();
  if (!token.access_token) {
    throw new Error("Google OAuthのアクセストークンが空です。");
  }
  return token.access_token;
}

/** Firestore REST APIの型付きJSONを通常のJavaScript値へ変換します。 */
function decodeValue(value) {
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("nullValue" in value) return null;
  if ("timestampValue" in value) return value.timestampValue;
  if ("arrayValue" in value) return (value.arrayValue.values ?? []).map(decodeValue);
  if ("mapValue" in value) return decodeFields(value.mapValue.fields ?? {});
  throw new Error("未対応のFirestoreフィールド型です。");
}

function decodeFields(fields) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}

/**
 * フィールド順が異なるJSONでも同一内容かを判定するために正規化します。
 * Firestore文書の順序だけを理由に、誤って変更ありと判断しないようにします。
 */
export function canonicalJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/** 取得できた対戦記録は不正なものを黙って捨てず、公開を中断します。 */
export function assertValidBatch(batch) {
  const hasBeys = Array.isArray(batch?.["left-bey"]?.parts)
    && Array.isArray(batch?.["right-bey"]?.parts)
    && !!batch["left-bey"].parts.length
    && !!batch["right-bey"].parts.length;
  const hasEvents = Array.isArray(batch?.events)
    && batch.events.length >= 50
    && batch.events.length <= 500
    && batch.events.every((event) => SIDES.includes(event?.side)
      && FINISH_TYPES.includes(event?.finish));
  const hasIdentity = batch?.version === 1
    && typeof batch["batch-id"] === "string"
    && !!batch["batch-id"]
    && typeof batch["owner-id"] === "string"
    && !!batch["owner-id"]
    && typeof batch["created-at"] === "string"
    && !!batch["created-at"];
  if (!hasBeys || !hasEvents || !hasIdentity) {
    throw new Error("有効な詳細対戦投稿ではありません（バッチID・ベイ・件数を確認してください）。");
  }
}

/** GCM認証タグ付きAES暗号化を行い、公開内容を外部から改変できない形で保存します。 */
export function encryptArchive(data, keyId, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(secret, "base64"), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return {
    version: 1,
    "private-data": {
      "key-id": keyId,
      iv: iv.toString("base64"),
      ciphertext: Buffer.concat([encrypted, cipher.getAuthTag()]).toString("base64"),
    },
  };
}

export function decryptArchive(archive, secret) {
  const payload = archive?.["private-data"];
  if (!payload?.iv || !payload?.ciphertext) {
    throw new Error("公開JSONの暗号化形式が不正です。");
  }
  const ciphertext = Buffer.from(payload.ciphertext, "base64");
  if (ciphertext.length < 17) {
    throw new Error("公開JSONの暗号化データが破損しています。");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(secret, "base64"),
    Buffer.from(payload.iv, "base64"),
  );
  decipher.setAuthTag(ciphertext.subarray(-16));
  const decrypted = Buffer.concat([
    decipher.update(ciphertext.subarray(0, -16)),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString("utf8"));
}

/** Firestoreの暗号鍵を取得します。鍵の値はログや成果物へ出しません。 */
async function loadKeys(token) {
  const response = await requestWithTimeout(firestoreUrl(SECRET_DOCUMENT), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new Error(`暗号鍵情報をFirestoreから読めません（HTTP ${response.status}）。`);
  }
  const data = decodeFields((await response.json()).fields ?? {});
  const keyId = data["active-key-id"];
  const secret = data.keys?.[keyId];
  if (!keyId || !secret) {
    throw new Error("有効な暗号鍵がありません。");
  }
  return { keyId, secret, keys: data.keys };
}

/** 文書更新時刻も保持し、削除時の競合防止に利用します。 */
async function loadPending(token) {
  const documents = [];
  let pageToken = "";
  do {
    const query = new URLSearchParams({ pageSize: "300" });
    if (pageToken) query.set("pageToken", pageToken);
    const response = await requestWithTimeout(`${firestoreUrl(COLLECTION)}?${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new Error(`Firestoreの対戦投稿を読めません（HTTP ${response.status}）。`);
    }
    const data = await response.json();
    for (const doc of data.documents ?? []) {
      const batch = {
        ...decodeFields(doc.fields ?? {}),
        "batch-id": doc.name.split("/").at(-1),
      };
      assertValidBatch(batch);
      if (!doc.updateTime) {
        throw new Error("Firestore文書の更新時刻が取得できません。");
      }
      documents.push({ batch, updateTime: doc.updateTime });
    }
    pageToken = data.nextPageToken ?? "";
  } while (pageToken);
  return documents;
}

/** 公開URLから実体を取得します。404以外の失敗は未公開として扱いません。 */
async function fetchPublished({ allowMissing }) {
  const url = new URL(requiredEnv("BATTLE_ANALYSIS_PUBLIC_URL"));
  url.searchParams.set("verify", String(Date.now()));
  const response = await requestWithTimeout(url.toString(), { cache: "no-store" });
  if (response.status === 404 && allowMissing) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`Worker公開JSONの取得に失敗しました（HTTP ${response.status}）。`);
  }
  const body = Buffer.from(await response.arrayBuffer());
  return { body, archive: JSON.parse(body.toString("utf8")) };
}

/** 復号後の全投稿が正常か、重複IDがないかを確認します。 */
export function validateArchiveBatches(archive, keys) {
  const keyId = archive?.["private-data"]?.["key-id"];
  const secret = keys?.[keyId];
  if (!secret) {
    throw new Error("公開JSONの復号鍵が見つかりません。");
  }
  const data = decryptArchive(archive, secret);
  if (!Array.isArray(data.batches)) {
    throw new Error("公開JSONにbatches配列がありません。");
  }
  const byId = new Map();
  for (const batch of data.batches) {
    assertValidBatch(batch);
    if (byId.has(batch["batch-id"])) {
      throw new Error("公開JSONのbatch-idが重複しています。");
    }
    byId.set(batch["batch-id"], batch);
  }
  return byId;
}

/**
 * Firestoreの新規投稿と既存公開JSONを結合します。
 * 投稿内容が変わらなければ元の暗号化JSONを維持し、R2書込を省略します。
 */
async function prepare() {
  const token = await getAccessToken();
  const [{ keyId, secret, keys }, pending] = await Promise.all([
    loadKeys(token),
    loadPending(token),
  ]);
  const old = await fetchPublished({ allowMissing: true });
  const oldBatches = old ? validateArchiveBatches(old.archive, keys) : new Map();
  const merged = new Map(oldBatches);
  for (const { batch } of pending) {
    merged.set(batch["batch-id"], batch);
  }

  let hasChanges = !old || keyId !== old.archive["private-data"]["key-id"];
  for (const [id, batch] of merged) {
    const previous = oldBatches.get(id);
    if (!previous || canonicalJson(previous) !== canonicalJson(batch)) {
      hasChanges = true;
    }
  }
  if (oldBatches.size !== merged.size) {
    hasChanges = true;
  }

  const archive = hasChanges
    ? encryptArchive({ batches: Array.from(merged.values()) }, keyId, secret)
    : old.archive;
  const output = hasChanges
    ? Buffer.from(JSON.stringify(archive) + "\n")
    : old.body;

  // 生成後に復号・件数検証を実施し、誤ったJSONをR2へ書き込まないようにします。
  const check = validateArchiveBatches(archive, keys);
  if (check.size !== merged.size) {
    throw new Error("暗号化JSONの復号検証で件数が一致しません。");
  }

  const manifest = {
    "sha256": sha256(output),
    "batch-count": merged.size,
    "pending-count": pending.length,
    "upload-required": hasChanges,
  };
  await mkdir(dirname(OBJECT_FILE), { recursive: true });
  await mkdir(dirname(MANIFEST_FILE), { recursive: true });
  await writeFile(OBJECT_FILE, output);
  await writeFile(MANIFEST_FILE, JSON.stringify(manifest, null, 2) + "\n");
  console.log(
    `公開準備成功: ${merged.size}バッチ、Firestore待機${pending.length}バッチ、アップロード${hasChanges ? "必要" : "不要"}`,
  );
}

/** Workerから取得した配信内容をSHA-256で比較し、件数・暗号化内容も検証します。 */
async function verify() {
  const [manifest, expected] = await Promise.all([
    readFile(MANIFEST_FILE, "utf8").then(JSON.parse),
    readFile(OBJECT_FILE),
  ]);
  if (manifest.sha256 !== sha256(expected)) {
    throw new Error("マニフェストと生成ファイルのハッシュが一致しません。");
  }
  const published = await fetchPublished({ allowMissing: false });
  if (sha256(published.body) !== manifest.sha256) {
    throw new Error("Worker公開JSONが生成したものと一致しません。Firestoreは保持します。");
  }
  const token = await getAccessToken();
  const { keys } = await loadKeys(token);
  const batches = validateArchiveBatches(published.archive, keys);
  if (batches.size !== manifest["batch-count"]) {
    throw new Error("Worker公開JSONのバッチ件数が一致しません。");
  }
  console.log(`公開検証成功: SHA-256=${manifest.sha256}、${batches.size}バッチ。`);
}

/**
 * 公開・検証とは独立した手動の削除処理です。
 * 利用者が公開JSONのSHA-256を確認して入力した場合だけ実行します。
 *
 * 新規追加された未公開データは除外し、同一IDで内容が異なる場合は削除を中止。
 * FirestoreのupdateTimeを条件にして競合更新も保護します。
 */
async function cleanup() {
  const actualConfirmation = requiredEnv("BATTLE_ANALYSIS_DELETE_CONFIRMATION");
  if (actualConfirmation !== CLEANUP_CONFIRMATION) {
    throw new Error("削除実行の明示的な確認文字列が一致しません。");
  }
  const expectedHash = requiredEnv("BATTLE_ANALYSIS_EXPECTED_SHA256");
  if (!hasCanonicalSha256Hex(expectedHash)) {
    throw new Error("期待するSHA-256には64文字の16進数を指定してください。");
  }

  const published = await fetchPublished({ allowMissing: false });
  if (sha256(published.body) !== expectedHash) {
    throw new Error("指定されたSHA-256と公開JSONが一致しません。削除は実施しません。");
  }
  const token = await getAccessToken();
  const [{ keys }, pending] = await Promise.all([loadKeys(token), loadPending(token)]);
  const archived = validateArchiveBatches(published.archive, keys);

  // すべての候補を削除前に照合し、差異があれば1件も削除しません。
  const candidates = [];
  for (const doc of pending) {
    const saved = archived.get(doc.batch["batch-id"]);
    if (!saved) {
      continue; // 公開後に新しく届いた投稿は今回の削除対象外です。
    }
    if (canonicalJson(saved) !== canonicalJson(doc.batch)) {
      throw new Error("公開JSONとFirestoreの同一ID投稿が異なります。削除を中止しました。");
    }
    candidates.push(doc);
  }

  console.log(`削除前検証成功: ${archived.size}公開バッチ、削除候補${candidates.length}件、未公開${pending.length - candidates.length}件。`);
  for (const doc of candidates) {
    const id = encodeURIComponent(doc.batch["batch-id"]);
    const query = new URLSearchParams({ "currentDocument.updateTime": doc.updateTime });
    const url = `${firestoreUrl(`${COLLECTION}/${id}`)}?${query}`;
    const response = await requestWithTimeout(url, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new Error(`Firestoreの検証済み文書を削除できません（HTTP ${response.status}）。残りは保持します。`);
    }
  }
  console.log(`検証済みの${candidates.length}件を削除しました。未公開の新規投稿は保持しました。`);
}

async function main() {
  const command = process.argv[2];
  if (command === "prepare") return prepare();
  if (command === "verify") return verify();
  if (command === "cleanup") return cleanup();
  throw new Error("使用方法: node scripts/publish-battle-analysis.mjs prepare|verify|cleanup");
}

const isMainModule = !!process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMainModule) {
  await main();
}
