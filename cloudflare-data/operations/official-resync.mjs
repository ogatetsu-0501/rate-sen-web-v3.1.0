import { hasOperationDigest } from "./operation-plan-values.mjs";
import { assertGlobalPublisher, PublicationRequestError } from "../publication/publication-errors.mjs";
import { callPublicationCoordinator, CoordinatorError } from "../publication/static-publication-coordinator.mjs";
import { readStaticCodeBase, sameVersion, verifyVersionUpdateSignature } from "./static-code-publication.mjs";
import { readStaticCatalog, readCatalogAsset } from "../storage/static-data-catalog.mjs";
import { staticDeploymentConfig } from "../publication/static-update.mjs";
import { runStaticPublication } from "../publication/static-publication-runner.mjs";
import { createStaticCatalogVersion, activatePreviewAssetVersion, readActivePreviewDeployment } from "../storage/static-assets-deployment.mjs";
import { OFFICIAL_RESYNC_CONFIRMATION, officialResyncMessage, validResyncProof, prepareOfficialResync } from "./official-resync-package.mjs";

const DEFAULT_OPERATIONS = { create: createStaticCatalogVersion, activate: activatePreviewAssetVersion, active: readActivePreviewDeployment };

function assertParallel(env, admin) {
  assertGlobalPublisher(admin);
  if (env.STATIC_MIGRATION_FREEZE !== "true" || env.STATIC_PLAYER_AUTH_ENABLED === "true") {
    throw new PublicationRequestError("正式版からの同期は認証移行前に限定します。", 409);
  }
}

/** 署名済みの全体同期は認証移行前だけ許可し、通常更新と同じDOで排他します。 */
export async function publishOfficialResync(env, admin, input, operations = DEFAULT_OPERATIONS) {
  assertParallel(env, admin);
  const fields = ["expected-revision", "expected-active", "catalog-digest", "next-catalog-digest", "source-digest",
    "file-count", "update-token", "confirmation", "signature", "changes"];
  const valid = validResyncProof(input) && input.confirmation === OFFICIAL_RESYNC_CONFIRMATION
    && hasOperationDigest(input.signature ?? "") && Object.keys(input).length === fields.length
    && fields.every(field => Object.hasOwn(input, field));
  if (!valid) throw new PublicationRequestError("正式版同期の確認情報が不正です。");
  await verifyVersionUpdateSignature(env, input, officialResyncMessage);
  const base = await readStaticCodeBase(env, admin, operations);
  const matches = base["expected-revision"] === input["expected-revision"]
    && base["catalog-digest"] === input["catalog-digest"] && sameVersion(base["expected-active"], input["expected-active"]);
  if (!matches) throw new CoordinatorError("同期の基準配信版が変更されました。");
  const previous = await readStaticCatalog(env.STATIC_ASSETS, { revision: base["expected-revision"], "catalog-digest": base["catalog-digest"] });
  const prepared = await prepareOfficialResync(input.changes, base["expected-revision"] + 1, previous);
  if (prepared["catalog-digest"] !== input["next-catalog-digest"] || Object.keys(prepared.manifest).length !== input["file-count"]) {
    throw new PublicationRequestError("同期候補が署名済みカタログと一致しません。", 409);
  }

  // マスター内部のID消失も止めます。同期では追加・修正だけを扱い、削除は個別に確認します。
  for (const [path, field, id] of [["/data/players.json", "players", "player-id"], ["/data/parts.json", "parts", "part-id"]]) {
    const old = JSON.parse((await readCatalogAsset(env.STATIC_ASSETS, previous, path)).text)[field];
    const next = JSON.parse(input.changes[path])[field];
    if (!Array.isArray(old) || !Array.isArray(next)) throw new PublicationRequestError("同期マスターの形式が不正です。");
    const ids = new Set(next.map(item => item[id]));
    if (ids.size !== next.length || old.some(item => !ids.has(item[id]))) throw new PublicationRequestError("同期マスターのID消失を検出しました。", 409);
  }

  const namespace = env.PUBLICATION_COORDINATOR;
  const reserved = await callPublicationCoordinator(namespace, "reserve-official-sync", {
    owner: admin.uid, token: input["update-token"], revision: base["expected-revision"], active: base["expected-active"],
    "catalog-digest": base["catalog-digest"], "source-digest": input["source-digest"], "next-catalog-digest": input["next-catalog-digest"],
  });
  const result = await runStaticPublication(namespace, staticDeploymentConfig(env), reserved.reservation, prepared, operations);
  return syncReceipt(result["last-official-sync-receipt"]);
}

function syncReceipt(receipt) {
  return { status: "published", revision: receipt.revision, active: receipt.active,
    "catalog-digest": receipt["catalog-digest"], "source-digest": receipt["source-digest"] };
}

/** 結果不明時は同じ管理者・操作トークンの記録だけ照合し、配信要求を再送しません。 */
export async function readOfficialResyncReceipt(env, admin, token) {
  assertGlobalPublisher(admin);
  const state = await callPublicationCoordinator(env.PUBLICATION_COORDINATOR, "status");
  const receipt = state?.["last-official-sync-receipt"];
  if (!token || receipt?.owner !== admin.uid || receipt.token !== token) throw new PublicationRequestError("同期の確定記録がありません。", 404);
  return syncReceipt(receipt);
}

export async function reconcileOfficialResync(env, admin, token, operations = DEFAULT_OPERATIONS) {
  assertParallel(env, admin);
  const namespace = env.PUBLICATION_COORDINATOR;
  const state = await callPublicationCoordinator(namespace, "status");
  const receipt = state?.["last-official-sync-receipt"];
  if (!!token && receipt?.owner === admin.uid && receipt.token === token) return syncReceipt(receipt);
  const reservation = state?.reservation;
  const matches = !!token && reservation?.kind === "official-sync" && reservation.phase === "activation"
    && reservation.owner === admin.uid && reservation.token === token;
  if (!matches) throw new CoordinatorError("対象同期の照合待ち状態がありません。");
  const active = await operations.active(staticDeploymentConfig(env));
  if (active.versionId !== reservation.prepared.versionId) throw new CoordinatorError("同期の配信結果が未確定です。", 503);
  const result = await callPublicationCoordinator(namespace, "complete", { owner: admin.uid, fence: reservation.fence, active });
  return syncReceipt(result["last-official-sync-receipt"]);
}
