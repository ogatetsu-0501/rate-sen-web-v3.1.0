import { sha256Hex } from "./sha256-hex.mjs";
/** @typedef {import("./asset-manifest.d.mts").AssetManifestEntry} AssetManifestEntry */
/** @typedef {import("./asset-manifest.d.mts").AssetManifestResult} AssetManifestResult */
/** @typedef {import("./asset-manifest.d.mts").AssetManifestPrevious} AssetManifestPrevious */
/** @typedef {import("./asset-manifest.d.mts").StoredAssetManifest} StoredAssetManifest */
const MAX_ASSET_BYTES = 25 * 1024 * 1024;
const HEALTH_PATH = "/data/health.json";
const HEALTH_CONTENT = '{"status":"preview","schema-version":1,"note":"synthetic-assets-only"}\n';
const DATA_PATH = /^\/data\/(?:players|parts|notices|rating-state|statistics|tournaments\/index|tournaments\/\d{4}-\d{2}\/[a-zA-Z0-9_-]{1,128})\.json$/;

/** UTF-8のバイト列を、Workersでも利用できる標準APIでBase64に変換します。
 * @param {Uint8Array} bytes
 */
function toBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

/** 公開対象のパスを限定し、固定のヘルスチェックも同じ配信に含めます。
 * @param {Record<string, string>} files
 * @returns {[string, string][]}
 */
function assetEntries(files) {
  const entries = Object.entries(files ?? {});
  if (!entries.length) throw new Error("公開ファイルがありません。");
  for (const [path, content] of entries) {
    if (!DATA_PATH.test(path) || typeof content !== "string") {
      throw new Error("公開ファイルのパスまたは形式が不正です。");
    }
  }
  return [...entries, [HEALTH_PATH, HEALTH_CONTENT]];
}

/** 1ファイル分のハッシュとBase64を生成します。
 * @param {string} content
 * @returns {Promise<{entry: AssetManifestEntry, base64: string}>}
 */
export async function encodeAsset(content) {
  JSON.parse(content);
  const bytes = new TextEncoder().encode(content);
  if (bytes.byteLength > MAX_ASSET_BYTES) throw new Error("公開ファイルが25MiBを超えています。");
  const base64 = toBase64(bytes);
  const source = new TextEncoder().encode(base64 + "json");
  const hash = (await sha256Hex(source)).slice(0, 32);
  return { entry: { hash, size: bytes.byteLength }, base64 };
}

/** @param {unknown} input @returns {input is AssetManifestEntry} */
export function isManifestEntry(input) {
  const value = /** @type {AssetManifestEntry | null | undefined} */ (input);
  return !!value && typeof value.hash === "string" && /^[a-f0-9]{32}$/.test(value.hash)
    && Number.isSafeInteger(value.size) && value.size > 0 && value.size <= MAX_ASSET_BYTES;
}

/**
 * Cloudflare用ハッシュを生成します。サーバー確定済みの旧候補と
 * 文字列が完全に一致するファイルは再計算しません。
 * 旧候補を指定した場合、contentsには再計算したファイルだけが入ります。
 * @param {Record<string, string>} files
 * @param {AssetManifestPrevious} [previous]
 * @returns {Promise<AssetManifestResult>}
 */
export async function buildAssetManifest(files, previous) {
  /** @type {Record<string, AssetManifestEntry>} */
  const manifest = {};
  /** @type {Map<string, string>} */
  const contents = new Map();
  for (const [path, content] of assetEntries(files)) {
    const cached = previous?.manifest?.[path];
    const previousContent = path === HEALTH_PATH ? HEALTH_CONTENT : previous?.files?.[path];
    if (content === previousContent && isManifestEntry(cached)) {
      manifest[path] = cached;
      continue;
    }
    const { entry, base64 } = await encodeAsset(content);
    manifest[path] = entry;
    contents.set(entry.hash, base64);
  }
  return { manifest, contents };
}

/**
 * R2の確定済み候補に保存したmanifestを利用します。
 * 配信時は要求されたハッシュのファイルだけをBase64変換・再照合します。
 * @param {Record<string, string>} files
 * @param {Record<string, AssetManifestEntry>} manifest
 * @returns {StoredAssetManifest}
 */
export function readStoredAssetManifest(files, manifest) {
  const entries = assetEntries(files);
  const hasAllPaths = !!manifest && Object.keys(manifest).length === entries.length
    && entries.every(([path]) => Object.hasOwn(manifest, path) && isManifestEntry(manifest[path]));
  if (!hasAllPaths) throw new Error("保存済みアセット情報が不正です。");
  /** @type {Map<string, {entry: AssetManifestEntry, content: string}>} */
  const byHash = new Map();
  for (const [path, content] of entries) {
    const entry = manifest[path];
    byHash.set(entry.hash, { entry, content });
  }
  return {
    manifest,
    has: hash => byHash.has(hash),
    async get(hash) {
      const asset = byHash.get(hash);
      if (!asset) throw new Error("アップロード対象のハッシュが不正です。");
      const { entry, base64 } = await encodeAsset(asset.content);
      if (entry.hash !== hash || entry.size !== asset.entry.size) {
        throw new Error("保存済みアセットの内容が一致しません。");
      }
      return base64;
    },
  };
}
