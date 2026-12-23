import { hasStandardUuid } from "../../packages/shared/src/uuid-format.mjs";
import { callPublicationCoordinator, CoordinatorError } from "./static-publication-coordinator.mjs";
import { readPublicationCatalog, readCatalogAsset, prepareStaticCatalog } from "../storage/static-data-catalog.mjs";
import { reserveStaticPublication, runStaticPublication, reconcileStaticPublication } from "./static-publication-runner.mjs";
import { PublicationRequestError } from "./publication-errors.mjs";

const INDEX = "/data/tournaments/index.json";

export function staticDeploymentConfig(env) {
  return { accountId: env.CF_ACCOUNT_ID, apiToken: env.CF_API_TOKEN };
}

export async function readStaticJson(assets, catalog, path) {
  return JSON.parse((await readCatalogAsset(assets, catalog, path)).text);
}

/** 既に公開済みの版を読み、変更だけを構築する。予約の時点で実配信版・revisionを再照合する。 */
export async function publishStaticUpdate(env, owner, token, expectedRevision, buildChanges, operations, targetId) {
  if (!owner || typeof token !== "string" || !hasStandardUuid(token)) throw new PublicationRequestError("公開予約トークンが不正です。");
  const namespace = env.PUBLICATION_COORDINATOR;
  const config = staticDeploymentConfig(env);
  const state = await callPublicationCoordinator(namespace, "status");
  if (!state?.["catalog-digest"]) throw new PublicationRequestError("静的データの移行が完了していません。", 503);
  if (state.reservation?.phase === "activation") throw new CoordinatorError("配信結果を照合してから再試行してください。", 409);
  if (expectedRevision !== null && expectedRevision !== state.revision) throw new CoordinatorError("最新の配信版からやり直してください。");
  const catalog = await readPublicationCatalog(env.STATIC_ASSETS, state);
  const result = await buildChanges(catalog);
  // 再送で既存データと一致した場合、公開版を増やさない。
  if (!result.changes) return { revision: state.revision, value: result.value, reused: true };

  // 全体公開番号と大会一覧を同じ版に保つ。大会の実体や計算結果は変更しない。
  const index = await readStaticJson(env.STATIC_ASSETS, catalog, INDEX);
  if (index["publish-revision"] !== state.revision || !Array.isArray(index.tournaments)) {
    throw new PublicationRequestError("大会一覧の公開番号が一致しません。", 503);
  }
  if (Object.hasOwn(result.changes, INDEX)) throw new PublicationRequestError("大会一覧の直接更新は許可されていません。");
  const revision = state.revision + 1;
  const floor = result.playerIdFloor;
  if (floor !== undefined && (!Number.isSafeInteger(floor) || floor < 0)) throw new PublicationRequestError("選手採番基準が不正です。");
  result.changes[INDEX] = JSON.stringify({ ...index, ...(floor === undefined ? {} : { "player-id-floor": floor }),
    "publish-revision": revision, "generated-at": new Date().toISOString() });
  const prepared = await prepareStaticCatalog(env.STATIC_ASSETS, catalog, revision, result.changes);
  const reserved = await reserveStaticPublication(namespace, config, owner, token, state.revision, operations);
  if (reserved.reservation["proposal-digest"]) throw new CoordinatorError("大会公開の予約を他の更新には使用できません。");
  const bound = targetId ? await callPublicationCoordinator(namespace, "bind-target", {
    owner, fence: reserved.reservation.fence, "draft-target-id": targetId,
  }) : reserved;
  const confirmed = await runStaticPublication(namespace, config, bound.reservation, prepared, operations, result.verifyBeforeActivation);
  return { revision: confirmed.revision, value: result.value, reused: false };
}

/** 外部APIに再POSTせず実際の配信版を照合する。本人またはスーパー管理者のみ。
 * @returns {Promise<import("../../packages/shared/src/types/static-admin-api.ts").StaticPublicationConfirmedResponse>} */
export async function reconcileStaticUpdate(env, actor, operations) {
  const state = await callPublicationCoordinator(env.PUBLICATION_COORDINATOR, "status");
  const reservation = state?.reservation;
  if (!reservation || reservation.phase !== "activation") throw new CoordinatorError("照合対象の配信処理がありません。");
  if (actor.uid !== reservation.owner && actor.role !== "super-admin") {
    throw new PublicationRequestError("この公開処理を照合する権限がありません。", 403);
  }
  const result = await reconcileStaticPublication(env.PUBLICATION_COORDINATOR, staticDeploymentConfig(env), operations);
  return { revision: result.revision, status: "published" };
}
