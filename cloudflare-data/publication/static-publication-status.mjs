import { isPublishedRevisionNumber } from "../../packages/shared/src/publicationRevision.mjs";
import { hasStandardUuid } from "../../packages/shared/src/uuid-format.mjs";
import { CoordinatorError, callPublicationCoordinator, readPublicationCoordinatorStatus } from "./static-publication-coordinator.mjs";
import { PublicationConflictError, PublicationRequestError, legacyWorkerErrorStatus } from "./publication-errors.mjs";
import { reserveStaticPublication } from "./static-publication-runner.mjs";
import { staticDeploymentConfig } from "./static-update.mjs";


/** 管理画面に必要な状態のみ返し、他人のUID・トークン・暗号化情報は返しません。
 * @returns {Promise<import("../../packages/shared/src/types/static-admin-api.ts").StaticPublicationStatusResponse>}
 */
export async function loadStaticPublicationStatus(env, admin) {
  const { state, receipt } = await readPublicationCoordinatorStatus(env.PUBLICATION_COORDINATOR, { owner: admin.uid });
  if (!state?.["catalog-digest"]) throw new PublicationRequestError("静的データの移行が完了していません。", 503);
  const reservation = state.reservation;
  const uncertain = reservation?.phase === "activation";
  const reserved = !!reservation && (uncertain || reservation["expires-at"] > Date.now());
  const status = uncertain ? "activation-uncertain" : "published";
  const ownReceipt = receipt?.owner === admin.uid && receipt.revision <= state.revision;
  return {
    revision: state.revision, status, "published-revision": state.revision,
    "publication-reserved": reserved, "updated-at": "", "error-code": uncertain ? "activation-uncertain" : "",
    ...(ownReceipt ? { "published-draft-receipt": { revision: receipt.revision, "draft-token": receipt.token,
      "draft-target-id": receipt["draft-target-id"] } } : {}),
  };
}

/** DO応答の喪失時は予約の成否を断定せず、再送・自動解除もしない。配信版の照合は対象外。 */
async function coordinateDraft(namespace, action, input) {
  try {
    return await callPublicationCoordinator(namespace, action, input);
  } catch (error) {
    if (!(error instanceof Error) || error instanceof SyntaxError || error instanceof CoordinatorError
      || error instanceof PublicationRequestError || error instanceof PublicationConflictError) throw error;
    throw new CoordinatorError("公開予約の処理結果を確認できません。公開状態を確認してください。", legacyWorkerErrorStatus(error));
  }
}

/** 計算中断時の予約だけを解除する。配信開始後は照合以外の操作を禁止する。
 * @returns {Promise<import("../../packages/shared/src/types/static-admin-api.ts").StaticPublicationReleaseResponse>}
 */
export async function releaseStaticDraftReservation(env, admin, input) {
  const token = input?.token;
  if (typeof token !== "string" || !hasStandardUuid(token)) throw new PublicationRequestError("公開予約トークンが不正です。");
  await coordinateDraft(env.PUBLICATION_COORDINATOR, "release-reserved", { owner: admin.uid, token });
  return { status: "released" };
}

/** 固定済みマスター下書きの公開枠をFirestore確定前に取得します。
 * @returns {Promise<import("../../packages/shared/src/types/static-admin-api.ts").StaticPublicationReserveResponse>}
 */
export async function reserveStaticDraft(env, admin, input, operations) {
  const revision = input?.["expected-revision"];
  const token = input?.token;
  const valid = isPublishedRevisionNumber(revision) && typeof token === "string" && hasStandardUuid(token);
  if (!valid) throw new PublicationRequestError("公開予約の入力が不正です。");
  const current = await readPublicationCoordinatorStatus(env.PUBLICATION_COORDINATOR);
  if (!current?.["catalog-digest"]) throw new PublicationRequestError("静的データの移行が完了していません。", 503);
  const state = await reserveStaticPublication(env.PUBLICATION_COORDINATOR, staticDeploymentConfig(env), admin.uid, token, revision, operations, coordinateDraft);
  if (!state["catalog-digest"] || state.reservation["proposal-digest"]) throw new PublicationRequestError("マスター公開の予約が不正です。", 409);
  return { token, "expires-at": state.reservation["expires-at"] };
}
