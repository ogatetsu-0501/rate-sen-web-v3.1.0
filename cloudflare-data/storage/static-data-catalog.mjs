import { isPublishedRevisionNumber } from "../../packages/shared/src/publicationRevision.mjs";
import { sha256Hex } from "../../packages/shared/src/sha256-hex.mjs";
import { hasCanonicalSha256Hex } from "../../packages/shared/src/sha256-hex-format.mjs";
import { encodeAsset, isManifestEntry } from "../../packages/shared/src/asset-manifest.mjs";
import { isAdminAssetPath, validateAdminEnvelope } from "../admin/static-admin-crypto.mjs";

import { PublicWorkerError, PublicationRequestError, legacyWorkerErrorStatus } from "../publication/publication-errors.mjs";

class FixedCatalogReadError extends Error {}

export const CATALOG_PATH = "/data/catalog.json";
const HEALTH_PATH = "/data/health.json";
const HEALTH_CONTENT = '{"status":"preview","schema-version":1,"note":"synthetic-assets-only"}\n';
const PUBLIC_PATH = /^\/data\/(?:players|parts|notices|rating-state|statistics|health|tournaments\/index|tournaments\/\d{4}-\d{2}\/[a-zA-Z0-9_-]{1,128}|battle-analysis\/index|battle-analysis\/\d{4}-\d{2}\/[a-zA-Z0-9_-]{1,128})\.json$/;
const MAX_FILES = 20000;

function isDataPath(path) {
  return PUBLIC_PATH.test(path) || isAdminAssetPath(path);
}

async function digest(text) {
  const bytes = new TextEncoder().encode(text);
  return sha256Hex(bytes);
}

/** 配信済み一覧はDOに保持したSHA-256とリビジョンの両方で照合します。 */
function validateCatalog(value, revision) {
  const manifest = value?.manifest;
  const valid = value?.version === 1 && value.revision === revision
    && isPublishedRevisionNumber(revision)
    && !!manifest && typeof manifest === "object" && !Array.isArray(manifest)
    && Object.keys(manifest).length < MAX_FILES && Object.hasOwn(manifest, HEALTH_PATH)
    && Object.entries(manifest).every(([path, entry]) => isDataPath(path) && isManifestEntry(entry));
  if (!valid) throw new FixedCatalogReadError("静的データ一覧が不正です。");
  return value;
}

/** Static Assets bindingからだけ読み込み、外部の任意URLにはアクセスしません。 */
async function readAsset(assets, path) {
  if (!assets || typeof assets.fetch !== "function") throw new FixedCatalogReadError("静的データの読み取り設定が不足しています。");
  const response = await assets.fetch(new Request("https://static-assets.internal" + path, { redirect: "error" }));
  if (!response.ok) throw new FixedCatalogReadError("確定済み静的JSONを取得できません。");
  return response.text();
}

async function readVerifiedCatalogText(assets, state) {
  const expected = state?.["catalog-digest"];
  if (typeof expected !== "string" || !hasCanonicalSha256Hex(expected)) throw new FixedCatalogReadError("静的データの移行が完了していません。");
  const text = await readAsset(assets, CATALOG_PATH);
  if (await digest(text) !== expected) throw new FixedCatalogReadError("確定済み静的データ一覧が一致しません。");
  return { catalog: validateCatalog(JSON.parse(text), state.revision), text };
}

export async function readStaticCatalog(assets, state) {
  return (await readVerifiedCatalogText(assets, state)).catalog;
}

/** 通常の管理公開でのみ、配信元の失敗と要求本文の検証を区別します。 */
export async function readPublicationCatalog(assets, state) {
  try {
    return await readStaticCatalog(assets, state);
  } catch (error) {
    const message = error instanceof FixedCatalogReadError
      ? error.message
      : "確定済み静的データ一覧を読み取れません。";
    throw new PublicationRequestError(message, legacyWorkerErrorStatus(error));
  }
}

/** コード更新では元のcatalogを1バイトも変更せず、全ファイルを同じmanifestで再登録します。 */
export async function preserveStaticCatalog(assets, state) {
  const { catalog, text } = await readVerifiedCatalogText(assets, state);
  const original = await encodeAsset(text);
  const paths = new Map(Object.entries(catalog.manifest).map(([path, entry]) => [entry.hash, path]));
  return {
    catalog, "catalog-digest": state["catalog-digest"], manifest: { ...catalog.manifest, [CATALOG_PATH]: original.entry },
    has(hash) { return hash === original.entry.hash || paths.has(hash); },
    async get(hash) {
      if (hash === original.entry.hash) return original.base64;
      const path = paths.get(hash);
      if (!path) throw new PublicWorkerError("静的データのハッシュが不正です。");
      return (await readCatalogAsset(assets, catalog, path)).base64;
    },
  };
}

/** 必要なファイルだけ読み取り、確定済みハッシュとサイズを照合します。 */
export async function readCatalogAsset(assets, catalog, path) {
  if (!isDataPath(path) || !Object.hasOwn(catalog.manifest, path)) throw new PublicWorkerError("静的JSONの参照が不正です。");
  const text = await readAsset(assets, path);
  const { entry, base64 } = await encodeAsset(text);
  const expected = catalog.manifest[path];
  if (entry.hash !== expected.hash || entry.size !== expected.size) throw new PublicWorkerError("確定済み静的JSONの内容が一致しません。");
  return { text, base64 };
}

function isCatalogDelta(changes, removed) {
  return !!changes && typeof changes === "object" && !Array.isArray(changes) && Array.isArray(removed);
}

/**
 * 信頼済みサーバーの差分だけをマージします。クライアントの任意manifestを採用しません。
 * 既存パスは明示削除以外すべて維持し、Cloudflareから要求された場合だけ旧本体を取得します。
 */
export async function prepareStaticCatalog(assets, previous, revision, changes, removed = []) {
  const isRevisionValid = isPublishedRevisionNumber(revision) && (!previous || revision === previous.revision + 1);
  if (!isRevisionValid || !isCatalogDelta(changes, removed)) {
    throw new PublicWorkerError("静的データ更新の入力が不正です。");
  }
  if (previous) validateCatalog(previous, previous.revision);
  const manifest = { ...previous?.manifest };
  const byHash = new Map();
  const deleted = new Set(removed);
  for (const path of deleted) {
    if (!isDataPath(path) || path === HEALTH_PATH || !Object.hasOwn(manifest, path) || Object.hasOwn(changes, path)) {
      throw new PublicWorkerError("静的データの削除対象が不正です。");
    }
    delete manifest[path];
  }
  const entries = Object.entries(changes);
  if (Object.hasOwn(changes, HEALTH_PATH)) throw new PublicWorkerError("ヘルスチェックを変更できません。");
  if (!previous) entries.push([HEALTH_PATH, HEALTH_CONTENT]);
  for (const [path, text] of entries) {
    if (!isDataPath(path) || typeof text !== "string") throw new PublicWorkerError("静的データのパスまたは形式が不正です。");
    const value = JSON.parse(text);
    if (isAdminAssetPath(path)) validateAdminEnvelope(value);
    const { entry, base64 } = await encodeAsset(text);
    manifest[path] = entry;
    byHash.set(entry.hash, base64);
  }
  const catalog = validateCatalog({ version: 1, revision, manifest }, revision);
  const text = JSON.stringify(catalog);
  const catalogAsset = await encodeAsset(text);
  byHash.set(catalogAsset.entry.hash, catalogAsset.base64);
  const fullManifest = { ...manifest, [CATALOG_PATH]: catalogAsset.entry };
  // 未変更アセットの内容は最初から取得しません。要求されたハッシュだけ読みます。
  const oldPaths = new Map(Object.entries(manifest)
    .filter(([path]) => previous && !Object.hasOwn(changes, path))
    .map(([path, entry]) => [entry.hash, path]));
  return {
    catalog, "catalog-digest": await digest(text),
    manifest: fullManifest,
    has(hash) { return byHash.has(hash) || oldPaths.has(hash); },
    async get(hash) {
      if (byHash.has(hash)) return byHash.get(hash);
      const path = oldPaths.get(hash);
      if (!path) throw new PublicWorkerError("静的データのハッシュが不正です。");
      const asset = await readCatalogAsset(assets, previous, path);
      return asset.base64;
    },
  };
}
