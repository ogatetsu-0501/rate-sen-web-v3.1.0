import { assertGlobalPublisher, PublicationRequestError } from "../publication/publication-errors.mjs";
import { callPublicationCoordinator, CoordinatorError } from "../publication/static-publication-coordinator.mjs";
import { createStaticCatalogVersion, activatePreviewAssetVersion, readActivePreviewDeployment } from "../storage/static-assets-deployment.mjs";
import { reserveStaticPublication, runStaticPublication } from "../publication/static-publication-runner.mjs";
import { staticDeploymentConfig } from "../publication/static-update.mjs";
import { sameVersion } from "../operations/static-code-publication.mjs";

export const MIGRATION_CONFIRMATION = "PUBLISH_VERIFIED_STATIC_MIGRATION";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const DIGEST = /^[a-f0-9]{64}$/;
const DEFAULT_OPERATIONS = { create: createStaticCatalogVersion, activate: activatePreviewAssetVersion, active: readActivePreviewDeployment };

export function isLegacyPublicationFrozen(env) {
  return env.STATIC_MIGRATION_FREEZE === "true";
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
