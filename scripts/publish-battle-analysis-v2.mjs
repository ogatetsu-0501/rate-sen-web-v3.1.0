import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  assertValidBatch,
  canonicalJson,
  decryptArchive,
  encryptArchive,
  getAccessToken,
  loadKeys,
  loadPending,
  sha256,
} from "./publish-battle-analysis.mjs";

/**
 * 詳細対戦分析のv2アーカイブを維持するGitHub Actions用の処理です。
 * Firestoreの元投稿を保持したまま、新しい投稿だけを個別暗号化します。
 */
const ARCHIVE_URL_VARIABLE = "BATTLE_ANALYSIS_V2_PUBLIC_URL";
const OUTPUT_FILE = resolve(process.env.BATTLE_ANALYSIS_V2_OUTPUT_FILE ?? "battle-analysis-v2-output/batches.v2.json");
const MANIFEST_FILE = resolve(process.env.BATTLE_ANALYSIS_V2_MANIFEST_FILE ?? "battle-analysis-v2-output/manifest.json");

function archiveUrl() {
  const value = process.env[ARCHIVE_URL_VARIABLE];
  if (!value) {
    throw new Error(ARCHIVE_URL_VARIABLE + " が必要です。");
  }
  const url = new URL(value);
  if (url.protocol !== "https:") {
    throw new Error("詳細対戦分析v2にはHTTPSのURLを指定してください。");
  }
  url.searchParams.set("verify", String(Date.now()));
  return url.toString();
}

async function fetchPublishedV2() {
  const response = await fetch(archiveUrl(), {
    cache: "no-store",
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    throw new Error("v2アーカイブを取得できません（HTTP " + response.status + "）。移行済みの初期JSONを先に配置してください。");
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  return { bytes, archive: JSON.parse(bytes.toString("utf8")) };
}

/**
 * 各暗号文を復号し、マップの投稿ID/日時と中身を照合します。
 * 投稿が1件でも壊れている場合はアップロードを停止します。
 */
export function validateV2Archive(archive, keys) {
  const isValidArchive = archive?.version === 2
    && !!archive.batches
    && typeof archive.batches === "object"
    && !Array.isArray(archive.batches);
  if (!isValidArchive) {
    throw new Error("詳細対戦分析v2のアーカイブ形式が不正です。");
  }

  const batchesById = new Map();
  for (const [id, entry] of Object.entries(archive.batches)) {
    const payload = entry?.["private-data"];
    const secret = payload ? keys?.[payload["key-id"]] : "";
    if (!id || !secret || typeof entry?.["created-at"] !== "string") {
      throw new Error("詳細対戦分析v2の投稿ID・日時または暗号鍵が不正です。");
    }
    const batch = decryptArchive({ "private-data": payload }, secret);
    assertValidBatch(batch);
    const isConsistent = batch["batch-id"] === id
      && batch["created-at"] === entry["created-at"];
    if (!isConsistent) {
      throw new Error("暗号化された投稿ID・日時が公開メタデータと一致しません。");
    }
    batchesById.set(id, batch);
  }
  return batchesById;
}

/**
 * 既存の暗号文は一切作り直さず、新しい投稿だけ暗号化します。
 * 同じ投稿IDでも内容に差異があれば黙って上書きしません。
 */
export function mergeV2Archive(previousArchive, pending, keyId, secret, keys) {
  const previous = validateV2Archive(previousArchive, keys);
  const merged = Object.assign(Object.create(null), previousArchive.batches);
  let addedCount = 0;

  for (const { batch } of pending) {
    assertValidBatch(batch);
    const id = batch["batch-id"];
    const existing = previous.get(id);
    if (existing) {
      const isSame = canonicalJson(existing) === canonicalJson(batch);
      if (!isSame) {
        throw new Error("既存投稿とFirestore原本の内容が異なります: " + id);
      }
      continue;
    }

    const payload = encryptArchive(batch, keyId, secret)["private-data"];
    merged[id] = {
      "created-at": batch["created-at"],
      "private-data": payload,
    };
    addedCount += 1;
  }

  const archive = { version: 2, batches: merged };
  const verified = validateV2Archive(archive, keys);
  if (verified.size !== Object.keys(merged).length) {
    throw new Error("追加後の暗号化データの件数が一致しません。");
  }
  return { archive, addedCount, batchCount: verified.size };
}

async function prepare() {
  const accessToken = await getAccessToken();
  const [{ keyId, secret, keys }, pending, old] = await Promise.all([
    loadKeys(accessToken),
    loadPending(accessToken),
    fetchPublishedV2(),
  ]);

  const { archive, addedCount, batchCount } =
    mergeV2Archive(old.archive, pending, keyId, secret, keys);
  const shouldUpload = !!addedCount;
  const output = shouldUpload
    ? Buffer.from(JSON.stringify(archive) + "\n", "utf8")
    : old.bytes;

  const manifest = {
    "version": 2,
    "sha256": sha256(output),
    "batch-count": batchCount,
    "pending-count": pending.length,
    "added-count": addedCount,
    "upload-required": shouldUpload,
  };
  await mkdir(dirname(OUTPUT_FILE), { recursive: true });
  await mkdir(dirname(MANIFEST_FILE), { recursive: true });
  await writeFile(OUTPUT_FILE, output);
  await writeFile(MANIFEST_FILE, JSON.stringify(manifest, null, 2) + "\n");

  console.log("v2公開準備成功: " + batchCount + "投稿、今回追加" + addedCount + "投稿");
}

/** R2に反映された全投稿とSHA-256を改めて検証します。 */
async function verify() {
  const manifest = JSON.parse(await readFile(MANIFEST_FILE, "utf8"));
  const expected = await readFile(OUTPUT_FILE);
  if (sha256(expected) !== manifest["sha256"]) {
    throw new Error("アップロード元とマニフェストのSHA-256が一致しません。");
  }

  const published = await fetchPublishedV2();
  if (sha256(published.bytes) !== manifest["sha256"]) {
    throw new Error("v2公開JSONがアップロード元と一致しません。");
  }
  const token = await getAccessToken();
  const { keys } = await loadKeys(token);
  const batches = validateV2Archive(published.archive, keys);
  if (batches.size !== manifest["batch-count"]) {
    throw new Error("v2公開JSONの投稿数が一致しません。");
  }

  console.log("v2公開検証成功: " + batches.size + "投稿 / SHA-256=" + manifest["sha256"]);
}

async function main() {
  const command = process.argv[2];
  if (command === "prepare") {
    await prepare();
    return;
  }
  if (command === "verify") {
    await verify();
    return;
  }
  throw new Error("使用方法: node scripts/publish-battle-analysis-v2.mjs prepare|verify");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
