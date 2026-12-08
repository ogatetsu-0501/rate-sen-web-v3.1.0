import { assertGlobalPublisher } from "./publication-errors.mjs";
import { callPublicationCoordinator, CoordinatorError } from "./static-publication-coordinator.mjs";
import { readActivePreviewDeployment } from "../storage/static-assets-deployment.mjs";
import { staticDeploymentConfig } from "./static-update.mjs";
import { readStaticCatalog, readCatalogAsset } from "../storage/static-data-catalog.mjs";
import { sameVersion } from "../operations/static-code-publication.mjs";

const DEFAULT_OPERATIONS = { active: readActivePreviewDeployment };

/** 確定した実配信版と全静的ファイルのハッシュを照合します。移行処理には依存しません。 */
export async function verifyConfirmedStaticAssets(env, admin, revision, operations = DEFAULT_OPERATIONS) {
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
