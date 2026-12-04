import { assertGlobalPublisher, PublicationRequestError } from "./publication-errors.mjs";
import { readStaticCodeBase, sameVersion, verifyVersionUpdateSignature } from "./static-code-publication.mjs";
import { readStaticCatalog, prepareStaticCatalog } from "./static-data-catalog.mjs";
import { readStaticJson, staticDeploymentConfig } from "./static-update.mjs";
import { readAdminJson, readMasterState } from "./static-master-publication.mjs";
import { sealAdminAsset } from "./static-admin-crypto.mjs";
import { validStates, validateRatingHistory } from "./rating-history-validation.mjs";
import { callPublicationCoordinator, CoordinatorError } from "./static-publication-coordinator.mjs";
import { runStaticPublication } from "./static-publication-runner.mjs";
import { RATING_SCHEMA_CONFIRMATION, RATING_SCHEMA_FIELDS, ratingSchemaMessage } from "./static-rating-schema-signature.mjs";

const RATING = "/data/rating-state.json";
const HISTORY = "/data/admin/rating-history.json";
const INDEX = "/data/tournaments/index.json";
const LEGACY_FIELD = "absence-count";
const STATE_FIELDS = ["rating", "deviation", "volatility", "last-participated-on"];
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

/** この移行だけが旧欠席回数を認識します。他の値を変えず、未知の項目は推測で削除しません。 */
export function stripAbsenceCounts(players) {
  if (!validStates(players)) throw new PublicationRequestError("移行対象のレート状態が不正です。", 503);
  let count = 0;
  const states = Object.fromEntries(Object.entries(players).map(([id, state]) => {
    const { [LEGACY_FIELD]: previous, ...next } = state;
    const hasCount = Object.hasOwn(state, LEGACY_FIELD);
    const isValidCount = !hasCount || (Number.isSafeInteger(previous) && previous >= 0);
    const date = next["last-participated-on"];
    const isValidDate = !Object.hasOwn(next, "last-participated-on")
      || (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)));
    if (!isValidCount || !isValidDate || Object.keys(next).some(field => !STATE_FIELDS.includes(field))) {
      throw new PublicationRequestError("未知または不正なレート属性があるため移行を停止しました。", 503);
    }
    if (hasCount) count++;
    return [id, next];
  }));
  return { states, count };
}

async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

/** 現在の公開原本から、変換後の平文ハッシュと対象外ファイルのハッシュを計算します。 */
async function prepare(env, admin, keys, operations) {
  assertGlobalPublisher(admin);
  if (env.STATIC_PLAYER_AUTH_ENABLED !== "true") throw new PublicationRequestError("正式運用前の移行はできません。", 409);
  const base = await readStaticCodeBase(env, admin, operations);
  const catalog = await readStaticCatalog(env.STATIC_ASSETS, { revision: base["expected-revision"], "catalog-digest": base["catalog-digest"] });
  const rating = await readStaticJson(env.STATIC_ASSETS, catalog, RATING);
  const history = await readAdminJson(env, catalog, HISTORY, keys);
  const storage = await readMasterState(env, catalog, keys);
  const index = await readStaticJson(env.STATIC_ASSETS, catalog, INDEX);
  if (rating?.version !== 1 || index["publish-revision"] !== catalog.revision || !Array.isArray(index.tournaments)) {
    throw new PublicationRequestError("確定済みレートまたは大会一覧が不正です。", 503);
  }
  validateRatingHistory(history, storage["snapshot-catalog"]);
  const publicResult = stripAbsenceCounts(rating.players);
  let historyCount = 0;
  const checkpoints = history.checkpoints.map(checkpoint => {
    const result = stripAbsenceCounts(checkpoint.players);
    historyCount += result.count;
    return { ...checkpoint, players: result.states };
  });
  const nextRating = { ...rating, players: publicResult.states };
  const nextHistory = { ...history, checkpoints };
  const unchanged = Object.entries(catalog.manifest).filter(([path]) => ![RATING, HISTORY, INDEX].includes(path))
    .sort(([a], [b]) => a.localeCompare(b));
  // 大会一覧は公開番号だけを更新するため、その番号を除いた内容も照合対象に含めます。
  const { "publish-revision": indexRevision, ...indexContent } = index;
  const plan = { ...base, "rating-digest": await digest(nextRating), "history-digest": await digest(nextHistory),
    "unchanged-digest": await digest([unchanged, indexContent]), "public-count": publicResult.count, "history-count": historyCount,
    "file-count": Object.keys(catalog.manifest).length + 1 };
  const latest = await readStaticCodeBase(env, admin, operations);
  if (latest["expected-revision"] !== base["expected-revision"] || latest["catalog-digest"] !== base["catalog-digest"]
    || !sameVersion(latest["expected-active"], base["expected-active"])) throw new CoordinatorError("移行確認中に公開版が変更されました。");
  return { plan, catalog, index, nextRating, nextHistory };
}

/** 鍵や管理用平文を返さず、事前確認・事後確認で同じ変換後ハッシュを取得します。 */
export async function inspectRatingSchema(env, admin, keys, operations) {
  return (await prepare(env, admin, keys, operations)).plan;
}

/** 署名済み計画の差分だけを同一DOで排他公開します。再計算やファイル削除は行いません。 */
export async function migrateRatingSchema(env, admin, input, keys, operations) {
  assertGlobalPublisher(admin);
  const fields = [...RATING_SCHEMA_FIELDS, "update-token", "confirmation", "signature"];
  const valid = !!input && Object.keys(input).length === fields.length && fields.every(field => Object.hasOwn(input, field))
    && UUID.test(input["update-token"] ?? "") && /^[a-f0-9]{64}$/.test(input.signature ?? "")
    && input.confirmation === RATING_SCHEMA_CONFIRMATION;
  if (!valid) throw new PublicationRequestError("レート形式移行の確認情報が不正です。");
  await verifyVersionUpdateSignature(env, input, ratingSchemaMessage);
  const { plan, catalog, index, nextRating, nextHistory } = await prepare(env, admin, keys, operations);
  const matches = RATING_SCHEMA_FIELDS.every(field => field === "expected-active"
    ? sameVersion(input[field], plan[field]) : input[field] === plan[field]);
  if (!matches) throw new CoordinatorError("移行計画作成後に公開版が変更されました。");
  if (!plan["public-count"] && !plan["history-count"]) return { status: "unchanged", revision: catalog.revision };
  const changes = {};
  if (plan["public-count"]) changes[RATING] = JSON.stringify(nextRating);
  if (plan["history-count"]) changes[HISTORY] = await sealAdminAsset(HISTORY, nextHistory, keys);
  changes[INDEX] = JSON.stringify({ ...index, "publish-revision": catalog.revision + 1 });
  const prepared = await prepareStaticCatalog(env.STATIC_ASSETS, catalog, catalog.revision + 1, changes);
  // 既存の配信版と予約の基準を固定し、他の更新が先行した場合は候補を破棄します。
  const namespace = env.PUBLICATION_COORDINATOR;
  const reserved = await callPublicationCoordinator(namespace, "reserve", {
    owner: admin.uid, token: input["update-token"], revision: catalog.revision, active: plan["expected-active"],
  });
  if (reserved.reservation["proposal-digest"] || reserved.reservation["draft-target-id"]) {
    throw new CoordinatorError("別の公開申請の予約を使用できません。");
  }
  const result = await runStaticPublication(namespace, staticDeploymentConfig(env), reserved.reservation, prepared, operations);
  return { status: "published", revision: result.revision, "catalog-digest": result["catalog-digest"], active: result.active };
}
