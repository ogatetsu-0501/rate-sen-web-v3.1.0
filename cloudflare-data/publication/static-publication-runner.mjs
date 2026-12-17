import { STATIC_RECONCILIATION_UNCONFIRMED } from "../../packages/shared/src/static-publication-messages.mjs";
import { callPublicationCoordinator, CoordinatorError } from "./static-publication-coordinator.mjs";
import { createStaticCatalogVersion, activatePreviewAssetVersion, readActivePreviewDeployment } from "../storage/static-assets-deployment.mjs";

const DEFAULT_OPERATIONS = {
  create: createStaticCatalogVersion, activate: activatePreviewAssetVersion, active: readActivePreviewDeployment,
};

/** 最新の実配信版と照合してから予約を取得します。初期登録は移行処理に限定します。 */
export async function reserveStaticPublication(namespace, config, owner, token, revision, operations = DEFAULT_OPERATIONS, coordinate = callPublicationCoordinator) {
  const active = await operations.active(config);
  return coordinate(namespace, "reserve", { owner, token, revision, active });
}

/** 検証済み完全ファイル一覧を公開します。データをDOに保存しません。 */
export async function runStaticPublication(namespace, config, reservation, assets, operations = DEFAULT_OPERATIONS, verifyBeforeActivation = async () => {}) {
  const input = { owner: reservation.owner, fence: reservation.fence };
  let state = await callPublicationCoordinator(namespace, "start-upload", input);
  let hasActivationStarted = false;
  try {
    const isCode = reservation.kind === "code";
    const nextRevision = state.revision + (isCode ? 0 : 1);
    const sameKind = (state.reservation.kind === "code") === isCode;
    const keepsCatalog = !isCode || assets["catalog-digest"] === state["catalog-digest"];
    if (!sameKind || !keepsCatalog || assets.catalog?.revision !== nextRevision) throw new CoordinatorError("静的データ一覧のリビジョンまたはハッシュが不正です。");
    const prepared = await operations.create(config, assets, nextRevision);
    state = await callPublicationCoordinator(namespace, "prepare", { ...input, prepared, "catalog-digest": assets["catalog-digest"] });
    await operations.activate(config, prepared, undefined, async () => {
      // 状態の書き込み応答が失われた場合も、切り替え要求を送らず照合待ちにします。
      await verifyBeforeActivation();
      hasActivationStarted = true;
      await callPublicationCoordinator(namespace, "begin-activation", input);
    });
    const active = await operations.active(config);
    return await callPublicationCoordinator(namespace, "complete", { ...input, active });
  } catch (error) {
    if (!hasActivationStarted) {
      // 準備中の失敗は候補を引き継がず、同じ確定版から再計算します。
      await callPublicationCoordinator(namespace, "release", input).catch(() => {});
      throw error;
    }
    // 外部POSTの成否が不明な場合は、解除・再送を禁止して実配信版を照合します。
    throw new CoordinatorError("配信結果の照合が必要です。", 503);
  }
}

/** 配信切り替えの応答喪失を、外部APIの読み取りだけで解決します。 */
export async function reconcileStaticPublication(namespace, config, operations = DEFAULT_OPERATIONS) {
  const state = await callPublicationCoordinator(namespace, "status");
  const reservation = state?.reservation;
  if (reservation?.phase !== "activation") throw new CoordinatorError("照合対象の配信処理がありません。");
  const active = await operations.active(config);
  if (active.versionId !== reservation.prepared.versionId) {
    throw new CoordinatorError(STATIC_RECONCILIATION_UNCONFIRMED, 503);
  }
  return callPublicationCoordinator(namespace, "complete", {
    owner: reservation.owner, fence: reservation.fence, active,
  });
}
