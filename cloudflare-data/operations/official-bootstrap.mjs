import { hasOperationDigest, hasOperationUuid } from "./operation-plan-values.mjs";
import { assertGlobalPublisher, PublicationRequestError } from "../publication/publication-errors.mjs";
import { callPublicationCoordinator, CoordinatorError } from "../publication/static-publication-coordinator.mjs";
import { readStaticCatalog, readCatalogAsset } from "../storage/static-data-catalog.mjs";
import { readActivePreviewDeployment } from "../storage/static-assets-deployment.mjs";
import { staticDeploymentConfig } from "../publication/static-update.mjs";
import { sameVersion, verifyVersionUpdateSignature } from "./static-code-publication.mjs";
import { OFFICIAL_BOOTSTRAP_CONFIRMATION, officialBootstrapMessage } from "./official-bootstrap-signature.mjs";
import { isAdminAssetPath, openAdminAsset } from "../admin/static-admin-crypto.mjs";

const DEFAULT_OPERATIONS = { active: readActivePreviewDeployment };

function assertBootstrapEnabled(env) {
  const digest = env.STATIC_BOOTSTRAP_CATALOG_DIGEST;
  const enabled = env.STATIC_MIGRATION_FREEZE === "true" && hasOperationDigest(digest ?? "");
  if (!enabled) throw new PublicationRequestError("初回配備の固定カタログが設定されていません。", 409);
  return digest;
}

/** 初回に実配信された全JSONを確認します。DOは未登録の場合だけ許可します。 */
export async function inspectOfficialBootstrap(env, admin, adminKeys, operations = DEFAULT_OPERATIONS) {
  assertGlobalPublisher(admin);
  const digest = assertBootstrapEnabled(env);
  const namespace = env.PUBLICATION_COORDINATOR;
  if (await callPublicationCoordinator(namespace, "status")) throw new CoordinatorError("初回公開状態は既に登録済みです。");
  const config = staticDeploymentConfig(env);
  const active = await operations.active(config);
  const catalog = await readStaticCatalog(env.STATIC_ASSETS, { revision: 1, "catalog-digest": digest });
  const paths = Object.keys(catalog.manifest);
  const required = ["/data/tournaments/index.json", "/data/players.json", "/data/admin/players.json",
    "/data/admin/rating-history.json", "/data/admin/publication-state.json", "/data/battle-analysis/index.json",
    "/data/rating-state.json", "/data/statistics.json", "/data/parts.json", "/data/notices.json"];
  if (!required.every(path => Object.hasOwn(catalog.manifest, path))) throw new Error("初回配備の必須JSONが不足しています。");
  for (const path of paths) {
    const { text } = await readCatalogAsset(env.STATIC_ASSETS, catalog, path);
    // 配備済み管理鍵で全管理専用原本を復号できることも確認します。
    if (isAdminAssetPath(path)) await openAdminAsset(path, text, adminKeys);
    if (path === "/data/tournaments/index.json" && JSON.parse(text)["publish-revision"] !== 1) {
      throw new Error("初回大会一覧の公開番号が不正です。");
    }
  }
  const latest = await operations.active(config);
  if (!sameVersion(active, latest) || await callPublicationCoordinator(namespace, "status")) {
    throw new CoordinatorError("照合中に配信状態が変更されました。");
  }
  return { status: "verified", revision: 1, "expected-active": active, "catalog-digest": digest, "file-count": paths.length + 1 };
}

/** 署名と配信済み全JSONが一致する場合だけ、初回の確定状態を一度登録します。 */
export async function registerOfficialBootstrap(env, admin, input, adminKeys, operations = DEFAULT_OPERATIONS) {
  assertGlobalPublisher(admin);
  const active = input?.["expected-active"];
  const valid = input?.confirmation === OFFICIAL_BOOTSTRAP_CONFIRMATION
    && hasOperationUuid(active?.versionId ?? "") && hasOperationUuid(active?.deploymentId ?? "")
    && hasOperationDigest(input["catalog-digest"] ?? "") && hasOperationDigest(input.signature ?? "");
  if (!valid) throw new PublicationRequestError("初回登録の確認情報が不正です。");
  if (input["catalog-digest"] !== assertBootstrapEnabled(env)) throw new CoordinatorError("固定カタログが一致しません。");
  await verifyVersionUpdateSignature(env, input, officialBootstrapMessage);
  const checked = await inspectOfficialBootstrap(env, admin, adminKeys, operations);
  if (!sameVersion(checked["expected-active"], active)) throw new CoordinatorError("初回登録の基準配信版が変更されました。");
  const confirmed = await callPublicationCoordinator(env.PUBLICATION_COORDINATOR, "initialize-official", {
    revision: 1, active, "catalog-digest": checked["catalog-digest"],
  });
  return { status: "registered", revision: confirmed.revision, active: confirmed.active,
    "catalog-digest": confirmed["catalog-digest"], "file-count": checked["file-count"] };
}
