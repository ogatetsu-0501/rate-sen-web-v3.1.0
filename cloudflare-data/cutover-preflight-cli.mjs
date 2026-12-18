import { fetchCliPublicDocument } from "./operations/cli-runtime.mjs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readActivePreviewVersion, readActivePreviewDeployment, inspectLegacyR2Bindings } from "./storage/static-assets-deployment.mjs";
import { createBootstrapBucket } from "./migration/bootstrap-worker-assets.mjs";
import { activePublicationReservation, activePublicationDomainLocks, readPublicationHead } from "./legacy/publication-store.mjs";
import { PREVIEW_ORIGIN } from "./static-code-cli.mjs";

const REQUIRED_SECRETS = ["CF_ACCOUNT_ID", "CF_API_TOKEN", "STATIC_ADMIN_KEYS", "STATIC_CODE_UPDATE_KEY"];
const WRITER_SECRETS = ["UID", "EMAIL", "PASSWORD", "API_KEY"].map(name => "PLAYER_AUTH_WRITER_" + name);

/** 公開URLへの読み取りにはCloudflareの認証情報を渡しません。 */
async function readPublicJson(path, fetcher) {
  const response = await fetchCliPublicDocument(PREVIEW_ORIGIN, path, fetcher);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("公開JSONの確認に失敗しました (HTTP " + response.status + ")。");
  return response.json();
}

function sameVersion(left, right) {
  return left.versionId === right.versionId && left.deploymentId === right.deploymentId;
}

function readRevision(value, field) {
  if (!value) return null;
  const revision = value[field];
  if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("公開JSONのリビジョンが不正です。");
  return revision;
}

/** 現状の配信を分類するだけ。Cloudflare・Firestoreへの書込みや予約の取得を行いません。 */
export async function inspectCutover(config, fetcher = fetch) {
  const { active, version } = await readActivePreviewVersion(config, fetcher);
  const r2 = inspectLegacyR2Bindings(version);
  const bindings = new Map(version.bindings.map(binding => [binding.name, binding]));
  const hasCoordinator = bindings.has("PUBLICATION_COORDINATOR");
  const hasAssets = bindings.has("STATIC_ASSETS");
  const frozen = bindings.get("STATIC_MIGRATION_FREEZE")?.text === "true";
  const authEnabled = bindings.get("STATIC_PLAYER_AUTH_ENABLED")?.text === "true";
  const missingSecrets = REQUIRED_SECRETS.filter(name => !bindings.has(name));
  const writerSecretCount = WRITER_SECRETS.filter(name => bindings.has(name)).length;
  const hasTournamentBucket = r2.includes("TOURNAMENT_R2");
  const bucket = hasTournamentBucket ? createBootstrapBucket(config, fetcher) : null;
  const head = bucket ? await readPublicationHead(bucket) : null;
  const index = await readPublicJson("/data/tournaments/index.json", fetcher);
  const catalog = await readPublicJson("/data/catalog.json", fetcher);
  const indexRevision = readRevision(index, "publish-revision");
  const catalogRevision = readRevision(catalog, "revision");
  if (index && !Array.isArray(index.tournaments)) throw new Error("大会一覧の形式が不正です。");
  if (catalog && (catalog.version !== 1 || !catalog.manifest || typeof catalog.manifest !== "object" || Array.isArray(catalog.manifest))) {
    throw new Error("静的カタログの形式が不正です。");
  }

  // 取得中に別の更新が入った場合は計画判断に使えないため停止します。
  const latest = await readActivePreviewDeployment(config, fetcher);
  const current = bucket ? await readPublicationHead(bucket) : null;
  if (!sameVersion(active, latest) || head?.etag !== current?.etag) throw new Error("点検中に配信版またはR2原本が変更されました。");

  const blockers = [];
  const hasLegacyReservation = !!head && (!!activePublicationReservation(head) || !!Object.keys(activePublicationDomainLocks(head)).length);
  const isPublishedLegacy = head?.status === "published" && head.record?.["published-revision"] === head.revision;
  const recorded = head?.record;
  const matchesLegacy = !!recorded && recorded["version-id"] === active.versionId && recorded["deployment-id"] === active.deploymentId;
  let next = "review-current-state";
  if (!hasAssets) blockers.push("static-assets-binding-missing");
  if (catalog) {
    if (!hasCoordinator || indexRevision !== catalogRevision) blockers.push("static-catalog-inconsistent");
    if (missingSecrets.length) blockers.push("required-secret-bindings-missing");
    if (!frozen) blockers.push("legacy-freeze-not-confirmed");
    if (writerSecretCount > 0 && writerSecretCount < WRITER_SECRETS.length) blockers.push("partial-writer-secrets");
    if (authEnabled && writerSecretCount !== WRITER_SECRETS.length) blockers.push("auth-secrets-missing");
    next = "verify-static-backup-and-auth-state";
  } else {
    if (r2.length !== 2) blockers.push("legacy-r2-bindings-missing");
    if (!isPublishedLegacy) blockers.push("legacy-source-not-published");
    if (hasLegacyReservation) blockers.push("legacy-reservation-active");
    if (indexRevision !== head?.revision) blockers.push("legacy-index-revision-mismatch");
    if (!hasCoordinator && !matchesLegacy) blockers.push("legacy-deployment-mismatch");
    if (hasCoordinator && (!frozen || missingSecrets.length)) blockers.push("bootstrap-settings-incomplete");
    next = hasCoordinator ? "verify-bootstrap-then-plan-static-migration" : "prepare-bootstrap-backup";
  }
  return {
    status: blockers.length ? "blocked" : "inspected",
    active,
    "coordinator-present": hasCoordinator,
    "static-assets-present": hasAssets,
    "legacy-freeze-configured": frozen,
    "auth-feature-enabled": authEnabled,
    "r2-bindings": r2,
    "missing-secret-bindings": missingSecrets,
    "writer-secret-count": writerSecretCount,
    "legacy-revision": head?.revision ?? null,
    "legacy-status": head ? head.status ?? "empty" : "not-bound",
    "legacy-published-revision": recorded?.["published-revision"] ?? null,
    "legacy-reservation-active": hasLegacyReservation,
    "legacy-deployment-matches": matchesLegacy,
    "public-index-revision": indexRevision,
    "public-tournament-count": index?.tournaments.length ?? null,
    "static-catalog-revision": catalogRevision,
    blockers,
    "next-check": blockers.length ? "resolve-blockers" : next,
  };
}

async function main() {
  if (process.argv.length !== 2) throw new Error("引数は不要です。");
  const report = await inspectCutover({ accountId: process.env.CLOUDFLARE_ACCOUNT_ID, apiToken: process.env.CLOUDFLARE_API_TOKEN });
  console.log(JSON.stringify(report, null, 2));
  // blockedも点検結果として表示し、後続の書込み操作には進めません。
  if (report.status === "blocked") process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => {
    console.error("切替前点検に失敗しました。Cloudflareの読み取り権限・公開URL・対象アカウントを確認してください。");
    process.exitCode = 1;
  });
}
