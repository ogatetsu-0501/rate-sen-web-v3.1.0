import { assertGlobalPublisher, PublicationRequestError } from "./publication-api.mjs";
import { callPublicationCoordinator, CoordinatorError } from "./static-publication-coordinator.mjs";
import { runStaticPublication } from "./static-publication-runner.mjs";
import { createStaticCodeVersion, activatePreviewAssetVersion, readActivePreviewDeployment } from "./static-assets-deployment.mjs";
import { preserveStaticCatalog } from "./static-data-catalog.mjs";
import { staticDeploymentConfig } from "./static-update.mjs";

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const DIGEST = /^[a-f0-9]{64}$/;
const MAX_CODE = 2 * 1024 * 1024;
const FIELDS = ["expected-revision", "expected-active", "catalog-digest", "update-token", "code", "signature"];
const encoder = new TextEncoder();
const DEFAULT_OPERATIONS = { create: createStaticCodeVersion, activate: activatePreviewAssetVersion, active: readActivePreviewDeployment };

function sameVersion(a, b) {
  return !!a && !!b && a.versionId === b.versionId && a.deploymentId === b.deploymentId;
}

function bytes(value) {
  return Uint8Array.from(atob(value), ch => ch.charCodeAt(0));
}

/** HMACはコード本体・固定配信先・基準データ・一意トークンを対象にします。 */
export function codeUpdateMessage(input) {
  return encoder.encode(JSON.stringify(["beyrate-data-preview-code-v1", input["expected-revision"],
    input["expected-active"].versionId, input["expected-active"].deploymentId,
    input["catalog-digest"], input["update-token"], input.code]));
}

async function verifySignature(env, input) {
  try {
    const raw = bytes(env.STATIC_CODE_UPDATE_KEY ?? "");
    if (raw.length !== 32) throw new Error("key");
    const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const signature = Uint8Array.from(input.signature.match(/../g), pair => parseInt(pair, 16));
    if (await crypto.subtle.verify("HMAC", key, signature, codeUpdateMessage(input))) return;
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
  assertGlobalPublisher(admin);
  const active = input?.["expected-active"];
  const valid = !!input && Object.keys(input).length === FIELDS.length && FIELDS.every(field => Object.hasOwn(input, field))
    && Number.isSafeInteger(input["expected-revision"]) && input["expected-revision"] >= 1
    && typeof active?.versionId === "string" && UUID.test(active.versionId)
    && typeof active?.deploymentId === "string" && UUID.test(active.deploymentId)
    && typeof input["catalog-digest"] === "string" && DIGEST.test(input["catalog-digest"])
    && typeof input["update-token"] === "string" && UUID.test(input["update-token"])
    && typeof input.signature === "string" && DIGEST.test(input.signature)
    && typeof input.code === "string" && !!input.code && input.code.length <= MAX_CODE
    && input.code.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(input.code);
  if (!valid) throw new PublicationRequestError("コード更新の入力が不正です。");
  await verifySignature(env, input);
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
  const result = await runStaticPublication(namespace, staticDeploymentConfig(env), reserved.reservation, prepared, codeOperations);
  return { status: "published", revision: result.revision, active: result.active, "catalog-digest": result["catalog-digest"] };
}
