import { buildAssetManifest, encodeAsset } from "../../packages/shared/src/asset-manifest.mjs";
import { hydrateDomainCandidate } from "../legacy/publication-candidate-storage.mjs";
import { readPublicationHead, activePublicationReservation, activePublicationDomainLocks } from "../legacy/publication-store.mjs";
import { readActivePreviewDeployment, readActivePreviewVersion } from "../storage/static-assets-deployment.mjs";
import { migrationDigest } from "./static-migration-digest.mjs";

const ROOT = "https://beyrate-data-preview.ogatetsushop.workers.dev";
const API = "https://api.cloudflare.com/client/v4";
const INDEX = "/data/tournaments/index.json";
const HEALTH = "/data/health.json";
const MASTERS = ["/data/players.json", "/data/parts.json", "/data/notices.json", "/data/rating-state.json", "/data/statistics.json"];
/** アセットの内部照合にはパスを残し、端末の診断からは省く。 */
class BootstrapAssetError extends Error {
  constructor(message, diagnostic = message) {
    super(message);
    this.diagnostic = diagnostic;
  }
}

export function bootstrapAssetDiagnostic(error) {
  return error instanceof BootstrapAssetError ? error.diagnostic : null;
}

const PUBLIC_PATH = /^\/data\/(?:players|parts|notices|rating-state|statistics|health|tournaments\/index|tournaments\/\d{4}-\d{2}\/[a-zA-Z0-9_-]{1,128})\.json$/;

function sameVersion(a, b) {
  return !!a && !!b && a.versionId === b.versionId && a.deploymentId === b.deploymentId;
}

/** 固定の移行元R2へのGETだけを提供します。認証トークンを公開Workerには送信しません。 */
export function createBootstrapBucket(config, fetcher = fetch) {
  if (!/^[a-f0-9]{32}$/i.test(config?.accountId ?? "") || !config.apiToken) throw new BootstrapAssetError("Cloudflare認証設定が不足しています。");
  return { async get(key) {
    const valid = typeof key === "string" && /^preview\/publications\/(?:current\.json|(?:candidates|objects)\/[a-zA-Z0-9_-]+\.json)$/.test(key);
    const isSnapshot = typeof key === "string" && /^preview\/snapshots\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.json$/.test(key);
    if (!valid && !isSnapshot) throw new BootstrapAssetError("移行元R2のキーが不正です。");
    const url = API + "/accounts/" + config.accountId + "/r2/buckets/beyrate-tournament-data/objects/" + key;
    const response = await fetcher(url, { headers: { authorization: "Bearer " + config.apiToken }, redirect: "error", cache: "no-store" });
    if (response.status === 404) return null;
    if (!response.ok) throw new BootstrapAssetError("移行元R2の取得に失敗しました (HTTP " + response.status + ")。");
    const etag = response.headers.get("etag");
    const text = await response.text();
    return { etag, async text() { return text; }, async json() { return JSON.parse(text); } };
  } };
}

/** 確定候補の参照から、公開対象の全パスと内容を厳密に検証します。 */
async function loadBootstrapSource(bucket, revision) {
  const head = await readPublicationHead(bucket);
  const valid = Number.isSafeInteger(revision) && revision >= 1 && head.revision === revision
    && head.status === "published" && head.record["published-revision"] === revision
    && !!head.candidateKey && head.record["published-candidate-key"] === head.candidateKey
    && !activePublicationReservation(head) && !Object.keys(activePublicationDomainLocks(head)).length;
  if (!valid) throw new BootstrapAssetError("移行元の確定公開版または予約状態が不正です。");
  const object = await bucket.get(head.candidateKey);
  if (!object) throw new BootstrapAssetError("確定候補がありません。");
  const candidate = await hydrateDomainCandidate(bucket, await object.json());
  const files = candidate.files;
  const index = JSON.parse(files?.[INDEX] ?? "null");
  const validIndex = candidate.revision === revision && index?.["publish-revision"] === revision
    && Array.isArray(index.tournaments) && MASTERS.every(path => typeof files[path] === "string");
  if (!validIndex) throw new BootstrapAssetError("確定候補の公開一覧が一致しません。");
  const paths = index.tournaments.map(entry => entry["asset-path"]);
  const expected = new Set([...MASTERS, INDEX, ...paths]);
  const validFiles = expected.size === MASTERS.length + 1 + paths.length
    && Object.keys(files).length === expected.size
    && [...expected].every(path => typeof path === "string" && PUBLIC_PATH.test(path) && path !== HEALTH && typeof files[path] === "string")
    && Object.keys(files).every(path => expected.has(path));
  if (!validFiles) throw new BootstrapAssetError("確定候補のファイル一覧が不正です。");
  for (const entry of index.tournaments) {
    const path = entry["asset-path"];
    const expectedPath = "/data/tournaments/" + entry["held-on"]?.slice(0, 7) + "/" + entry["tournament-id"] + ".json";
    if (path !== expectedPath) throw new BootstrapAssetError("大会の公開パスが一致しません。");
  }
  const prepared = await buildAssetManifest(files);
  return { head, files, manifest: prepared.manifest };
}

/** 公開URLは固定し、配信ファイルの実バイトを確定manifestと照合します。 */
async function fetchVerifiedBootstrapAssets(manifest, fetcher = fetch) {
  const files = {};
  for (const [path, expected] of Object.entries(manifest)) {
    if (!PUBLIC_PATH.test(path)) throw new BootstrapAssetError("公開対象外のパスです。");
    const url = new URL(path, ROOT);
    url.searchParams.set("bootstrap-check", crypto.randomUUID());
    const response = await fetcher(url.href, { cache: "no-store", redirect: "error", headers: { "cache-control": "no-cache" } });
    if (!response.ok) throw new BootstrapAssetError("配信中のJSONを取得できません: " + path, "配信中のJSONを取得できません。");
    const content = await response.text();
    const { entry } = await encodeAsset(content);
    if (entry.hash !== expected.hash || entry.size !== expected.size) throw new BootstrapAssetError("配信中のJSONが確定候補と一致しません: " + path, "配信中のJSONが確定候補と一致しません。");
    files[path] = content;
  }
  return files;
}

/** 初回更新のみ許可します。既存Static AssetsカタログやDOの導入済み環境は対象外です。 */
function readBootstrapHeaders(version) {
  const bindings = version.bindings;
  const modules = version.modules;
  if (!Array.isArray(bindings) || !Array.isArray(modules) || bindings.some(binding => binding.name === "PUBLICATION_COORDINATOR")
    || version.migration_tag || modules.some(module => module.name === "_redirects")) {
    throw new BootstrapAssetError("初回DO導入以外のコード更新には使用できません。");
  }
  const header = modules.find(module => module.name === "_headers");
  if (header?.content_type !== "text/plain" || !header.content_base64) throw new BootstrapAssetError("既存ヘッダーを確認できません。");
  return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(header.content_base64), ch => ch.charCodeAt(0)));
}

/** 旧配信とR2を同時に照合し、初回更新用のローカル退避内容を生成します。 */
export async function collectBootstrapAssets(config, revision, fetcher = fetch) {
  const bucket = createBootstrapBucket(config, fetcher);
  const { active, version } = await readActivePreviewVersion(config, fetcher);
  const headers = readBootstrapHeaders(version);
  const { head, files: expected, manifest } = await loadBootstrapSource(bucket, revision);
  const recorded = { versionId: head.record["version-id"], deploymentId: head.record["deployment-id"] };
  if (!sameVersion(recorded, active)) throw new BootstrapAssetError("R2の確定記録と実配信版が一致しません。");
  const files = await fetchVerifiedBootstrapAssets(manifest, fetcher);
  for (const [path, text] of Object.entries(expected)) {
    if (files[path] !== text) throw new BootstrapAssetError("公開JSONのバイト内容が一致しません: " + path, "公開JSONのバイト内容が一致しません。");
  }
  const current = await readPublicationHead(bucket);
  const latest = await readActivePreviewDeployment(config, fetcher);
  if (current.etag !== head.etag || !sameVersion(active, latest)) throw new BootstrapAssetError("退避中に公開版が変更されました。");
  const report = { version: 1, revision, active, "source-etag": head.etag, manifest,
    "headers-digest": await migrationDigest(headers) };
  return { files, headers, report: { ...report, "backup-digest": await migrationDigest(report) } };
}

/** 退避済みの内容を変更せずに配信したことを確認します。旧R2は読み取りのみです。 */
export async function verifyBootstrapDeployment(config, report, fetcher = fetch) {
  const { "backup-digest": digest, ...value } = report;
  if (value.version !== 1 || await migrationDigest(value) !== digest) throw new BootstrapAssetError("退避レポートが変更されています。");
  const bucket = createBootstrapBucket(config, fetcher);
  const head = await readPublicationHead(bucket);
  if (head.revision !== report.revision || head.etag !== report["source-etag"]) throw new BootstrapAssetError("移行元R2が変更されています。");
  const { active, version } = await readActivePreviewVersion(config, fetcher);
  if (sameVersion(active, report.active) || !version.bindings?.some(binding => binding.name === "PUBLICATION_COORDINATOR")
    || !version.bindings?.some(binding => binding.name === "STATIC_ASSETS")) throw new BootstrapAssetError("初回DO導入済みの配信版を確認できません。");
  const header = version.modules?.find(module => module.name === "_headers");
  if (!header?.content_base64 || header.content_type !== "text/plain") throw new BootstrapAssetError("配信後のヘッダーが不足しています。");
  const headers = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(header.content_base64), ch => ch.charCodeAt(0)));
  if (await migrationDigest(headers) !== report["headers-digest"]) throw new BootstrapAssetError("配信後のヘッダーが変更されています。");
  await fetchVerifiedBootstrapAssets(report.manifest, fetcher);
  const after = await readPublicationHead(bucket);
  if (after.etag !== head.etag || !sameVersion(active, await readActivePreviewDeployment(config, fetcher))) throw new BootstrapAssetError("照合中に公開版が変更されました。");
  return { revision: report.revision, active, "file-count": Object.keys(report.manifest).length, status: "verified" };
}
