import { assertGlobalPublisher, PublicationRequestError } from "./publication-errors.mjs";
import { callPublicationCoordinator, CoordinatorError } from "./static-publication-coordinator.mjs";
import { createStaticCatalogVersion, activatePreviewAssetVersion, readActivePreviewDeployment } from "./static-assets-deployment.mjs";
import { reserveStaticPublication, runStaticPublication } from "./static-publication-runner.mjs";
import { staticDeploymentConfig } from "./static-update.mjs";
import { readStaticCatalog, readCatalogAsset } from "./static-data-catalog.mjs";

export const MIGRATION_CONFIRMATION = "PUBLISH_VERIFIED_STATIC_MIGRATION";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const DIGEST = /^[a-f0-9]{64}$/;
const DEFAULT_OPERATIONS = { create: createStaticCatalogVersion, activate: activatePreviewAssetVersion, active: readActivePreviewDeployment };

export function isLegacyPublicationFrozen(env) {
  return env.STATIC_MIGRATION_FREEZE === "true";
}

function sameVersion(a, b) {
  return a?.versionId === b?.versionId && a?.deploymentId === b?.deploymentId;
}

/** dry-runで表示する基準版。実行時に手動デプロイやソース差分を検出するために必要です。 */
export async function readMigrationBase(env, admin, operations = DEFAULT_OPERATIONS) {
  assertGlobalPublisher(admin);
  const state = await callPublicationCoordinator(env.PUBLICATION_COORDINATOR, "status");
  if (state?.["catalog-digest"]) throw new CoordinatorError("既にStatic Assetsへ移行済みです。");
  if (state?.reservation?.phase === "activation") throw new CoordinatorError("初回配信の結果を照合してください。");
  return operations.active(staticDeploymentConfig(env));
}

/** 初回配信は移行元凍結・確認文字列・dry-run照合値を必須にします。 */
export async function publishInitialStaticMigration(env, admin, input, loadMigration, operations = DEFAULT_OPERATIONS) {
  assertGlobalPublisher(admin);
  const revision = input?.["expected-revision"];
  const token = input?.["migration-token"];
  const digest = input?.["source-digest"];
  const expectedActive = input?.["expected-active"];
  const valid = Number.isSafeInteger(revision) && revision >= 1 && revision < Number.MAX_SAFE_INTEGER
    && typeof token === "string" && UUID.test(token) && typeof digest === "string" && DIGEST.test(digest)
    && typeof expectedActive?.versionId === "string" && UUID.test(expectedActive.versionId)
    && typeof expectedActive?.deploymentId === "string" && UUID.test(expectedActive.deploymentId)
    && input.confirmation === MIGRATION_CONFIRMATION;
  if (!valid) throw new PublicationRequestError("初回配信の確認情報が不正です。");
  if (!isLegacyPublicationFrozen(env)) throw new PublicationRequestError("旧公開経路を停止してから移行してください。", 409);
  const namespace = env.PUBLICATION_COORDINATOR;
  const config = staticDeploymentConfig(env);
  const active = await readMigrationBase(env, admin, operations);
  if (!sameVersion(active, expectedActive)) throw new CoordinatorError("dry-run以降に配信版が変更されました。");
  const result = await loadMigration(revision);
  if (result["source-digest"] !== digest || result.prepared.catalog.revision !== revision + 1) {
    throw new CoordinatorError("dry-run以降に移行元が変更されました。");
  }
  // 初回だけ従来のrevisionを基準として登録します。catalog-digestは確定するまでnullです。
  // 通常の更新APIはその状態では動作しません。
  await callPublicationCoordinator(namespace, "initialize", { revision, active });
  const reserved = await reserveStaticPublication(namespace, config, admin.uid, token, revision, operations);
  const confirmed = await runStaticPublication(namespace, config, reserved.reservation, result.prepared, operations, result.verifySource);
  return { status: "published", revision: confirmed.revision, "source-revision": revision,
    "catalog-digest": confirmed["catalog-digest"], "file-count": Object.keys(result.prepared.manifest).length };
}

/** 初回配信後、実際のWorker版と全静的ファイルのハッシュを照合します。 */
export async function verifyInitialStaticMigration(env, admin, revision, operations = DEFAULT_OPERATIONS) {
  assertGlobalPublisher(admin);
  const state = await callPublicationCoordinator(env.PUBLICATION_COORDINATOR, "status");
  const active = await operations.active(staticDeploymentConfig(env));
  if (!state?.["catalog-digest"] || state.revision !== revision || state.reservation || !sameVersion(state.active, active)) {
    throw new CoordinatorError("確定済み配信版を確認できません。");
  }
  const catalog = await readStaticCatalog(env.STATIC_ASSETS, state);
  const paths = Object.keys(catalog.manifest);
  for (const path of paths) await readCatalogAsset(env.STATIC_ASSETS, catalog, path);
  const latest = await callPublicationCoordinator(env.PUBLICATION_COORDINATOR, "status");
  if (latest.revision !== revision || latest.reservation || !sameVersion(latest.active, active)
    || !sameVersion(await operations.active(staticDeploymentConfig(env)), active)) throw new CoordinatorError("照合中に配信版が変更されました。");
  return { status: "verified", revision, "file-count": paths.length + 1, "catalog-digest": state["catalog-digest"] };
}
