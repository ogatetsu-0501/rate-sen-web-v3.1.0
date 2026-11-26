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

