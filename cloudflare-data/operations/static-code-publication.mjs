import { hasOperationDigest, hasOperationUuid } from "./operation-plan-values.mjs";
import { assertGlobalPublisher, PublicationRequestError } from "../publication/publication-errors.mjs";
import { callPublicationCoordinator, CoordinatorError } from "../publication/static-publication-coordinator.mjs";
import { runStaticPublication } from "../publication/static-publication-runner.mjs";
import { createStaticCodeVersion, activatePreviewAssetVersion, readActivePreviewDeployment } from "../storage/static-assets-deployment.mjs";
import { preserveStaticCatalog } from "../storage/static-data-catalog.mjs";
import { staticDeploymentConfig } from "../publication/static-update.mjs";

import { MAX_CODE, codeUpdateMessage } from "./static-code-signature.mjs";
export { codeUpdateMessage } from "./static-code-signature.mjs";
const FIELDS = ["expected-revision", "expected-active", "catalog-digest", "update-token", "code", "signature"];
const DEFAULT_OPERATIONS = { create: createStaticCodeVersion, activate: activatePreviewAssetVersion, active: readActivePreviewDeployment };

export function sameVersion(a, b) {
  return !!a && !!b && a.versionId === b.versionId && a.deploymentId === b.deploymentId;
}

function bytes(value) {
  return Uint8Array.from(atob(value), ch => ch.charCodeAt(0));
}

export async function verifyVersionUpdateSignature(env, input, message) {
  try {
    const raw = bytes(env.STATIC_CODE_UPDATE_KEY ?? "");
    if (raw.length !== 32) throw new Error("key");
    const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const signature = Uint8Array.from(input.signature.match(/../g), pair => parseInt(pair, 16));
    if (await crypto.subtle.verify("HMAC", key, signature, message(input))) return;
  } catch { /* 秘密鍵・署名の詳細は返さない。 */ }
  throw new PublicationRequestError("コード更新の署名を確認できません。", 403);
}

/** コード更新の基準版を取得。管理者に秘密鍵・配信APIトークンは返しません。 */
export async function readStaticCodeBase(env, admin, operations = DEFAULT_OPERATIONS) {
  assertGlobalPublisher(admin);
  const state = await callPublicationCoordinator(env.PUBLICATION_COORDINATOR, "status");
  if (!state?.["catalog-digest"]) throw new CoordinatorError("静的データの移行が完了していません。", 503);
  const reservation = state.reservation;
  if (reservation && (reservation.phase === "activation" || reservation["expires-at"] > Date.now())) throw new CoordinatorError("別の公開処理が進行中です。");
  const active = await operations.active(staticDeploymentConfig(env));
  if (!sameVersion(active, state.active)) throw new CoordinatorError("確定版と実配信版が一致しません。");
  return { "expected-revision": state.revision, "expected-active": active, "catalog-digest": state["catalog-digest"] };
}

/** スーパー管理者かつ独立したデプロイ署名鍵を持つ運用者だけがコードを更新できます。 */
export async function publishStaticCode(env, admin, input, operations = DEFAULT_OPERATIONS) {
  return publishSignedStaticCode(env, admin, input, operations, codeUpdateMessage);
}

/** 用途ごとの署名と配信直前検証を使い、コード更新の共通手順を再利用します。 */
export async function publishSignedStaticCode(env, admin, input, operations, signatureMessage, verifyBeforeActivation = async () => {}) {
  assertGlobalPublisher(admin);
  const active = input?.["expected-active"];
  const valid = !!input && Object.keys(input).length === FIELDS.length && FIELDS.every(field => Object.hasOwn(input, field))
    && Number.isSafeInteger(input["expected-revision"]) && input["expected-revision"] >= 1
    && typeof active?.versionId === "string" && hasOperationUuid(active.versionId)
    && typeof active?.deploymentId === "string" && hasOperationUuid(active.deploymentId)
    && typeof input["catalog-digest"] === "string" && hasOperationDigest(input["catalog-digest"])
    && typeof input["update-token"] === "string" && hasOperationUuid(input["update-token"])
    && typeof input.signature === "string" && hasOperationDigest(input.signature)
    && typeof input.code === "string" && !!input.code && input.code.length <= MAX_CODE
    && input.code.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(input.code);
  if (!valid) throw new PublicationRequestError("コード更新の入力が不正です。");
  await verifyVersionUpdateSignature(env, input, signatureMessage);
  const base = await readStaticCodeBase(env, admin, operations);
  const matches = base["expected-revision"] === input["expected-revision"]
    && base["catalog-digest"] === input["catalog-digest"] && sameVersion(base["expected-active"], active);
  if (!matches) throw new CoordinatorError("コード更新の基準版が変更されました。");
  const namespace = env.PUBLICATION_COORDINATOR;
  const prepared = await preserveStaticCatalog(env.STATIC_ASSETS, { revision: base["expected-revision"], "catalog-digest": base["catalog-digest"] });
  // 種別も含めて原子的に予約するので、同じトークンでもデータ公開とは共用できません。
  const reserved = await callPublicationCoordinator(namespace, "reserve-code", {
    owner: admin.uid, token: input["update-token"], revision: base["expected-revision"],
    active, "catalog-digest": base["catalog-digest"],
  });
  const codeOperations = { ...operations, create: (config, assets, revision) => operations.create(config, assets, revision, input.code) };
  const result = await runStaticPublication(namespace, staticDeploymentConfig(env), reserved.reservation, prepared, codeOperations, verifyBeforeActivation);
  return { status: "published", revision: result.revision, active: result.active, "catalog-digest": result["catalog-digest"] };
}

/** 直近のコード更新を本人のトークンで照合。コード、署名、他者の識別情報は返さない。 */
export async function readStaticCodeReceipt(env, admin, token) {
  assertGlobalPublisher(admin);
  if (typeof token !== "string" || !hasOperationUuid(token)) throw new PublicationRequestError("コード更新トークンが不正です。");
  const state = await callPublicationCoordinator(env.PUBLICATION_COORDINATOR, "status");
  const receipt = state?.["last-code-receipt"];
  if (receipt?.owner !== admin.uid || receipt.token !== token) throw new PublicationRequestError("このコード更新の確定記録を確認できません。", 404);
  return { status: "published", revision: receipt.revision, active: receipt.active, "catalog-digest": receipt["catalog-digest"] };
}

/** コード更新の照合は、対象トークン・所有者・種別が一致した場合だけ行う。 */
export async function reconcileStaticCode(env, admin, token, operations = DEFAULT_OPERATIONS) {
  assertGlobalPublisher(admin);
  if (typeof token !== "string" || !hasOperationUuid(token)) throw new PublicationRequestError("コード更新トークンが不正です。");
  const namespace = env.PUBLICATION_COORDINATOR;
  const state = await callPublicationCoordinator(namespace, "status");
  const receipt = state?.["last-code-receipt"];
  if (receipt?.owner === admin.uid && receipt.token === token) return readStaticCodeReceipt(env, admin, token);
  const reservation = state?.reservation;
  const matches = reservation?.kind === "code" && reservation.phase === "activation"
    && reservation.owner === admin.uid && reservation.token === token;
  if (!matches) throw new CoordinatorError("対象コード更新の照合待ち状態がありません。");
  // 先ほど確認した予約のフェンスで確定する。他の予約を照合することはない。
  const active = await operations.active(staticDeploymentConfig(env));
  if (active.versionId !== reservation.prepared.versionId) throw new CoordinatorError("コード更新の配信結果が未確定です。", 503);
  await callPublicationCoordinator(namespace, "complete", { owner: admin.uid, fence: reservation.fence, active });
  return readStaticCodeReceipt(env, admin, token);
}
