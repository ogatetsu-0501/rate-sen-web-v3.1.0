import { hasOperationDigest, hasOperationUuid } from "./operation-plan-values.mjs";
import { OPERATION_SUFFIXES as OP_PATHS } from "./operation-paths.mjs";
import { prepareStaticCatalog } from "../storage/static-data-catalog.mjs";

export const OFFICIAL_RESYNC_PATH = OP_PATHS.officialResync;
export const OFFICIAL_RESYNC_CONFIRMATION = "PUBLISH_VERIFIED_OFFICIAL_RESYNC";
export const MAX_RESYNC_REQUEST_BYTES = 8 * 1024 * 1024;
export const INDEX_PATH = "/data/tournaments/index.json";
const HEALTH = "/data/health.json";
const REQUIRED = [INDEX_PATH, "/data/players.json", "/data/parts.json", "/data/notices.json",
  "/data/rating-state.json", "/data/statistics.json", "/data/admin/players.json",
  "/data/admin/rating-history.json", "/data/admin/publication-state.json", "/data/battle-analysis/index.json"];
const ID = /^[a-zA-Z0-9_-]{1,128}$/;

function validResyncBase(value) {
  const active = value?.["expected-active"];
  return Number.isSafeInteger(value?.["expected-revision"]) && value["expected-revision"] >= 1
    && value["expected-revision"] < Number.MAX_SAFE_INTEGER
    && typeof active?.versionId === "string" && hasOperationUuid(active.versionId)
    && typeof active?.deploymentId === "string" && hasOperationUuid(active.deploymentId)
    && typeof value["catalog-digest"] === "string" && hasOperationDigest(value["catalog-digest"]);
}

export function validResyncProof(value) {
  return validResyncBase(value) && typeof value["update-token"] === "string" && hasOperationUuid(value["update-token"])
    && typeof value["source-digest"] === "string" && hasOperationDigest(value["source-digest"])
    && typeof value["next-catalog-digest"] === "string" && hasOperationDigest(value["next-catalog-digest"])
    && Number.isSafeInteger(value["file-count"]) && value["file-count"] >= REQUIRED.length + 2;
}

/** 署名は固定配信先・基準版・新カタログ・原本照合値・操作トークンに結び付けます。 */
export function officialResyncMessage(input) {
  return new TextEncoder().encode(JSON.stringify(["beyrate-data-preview-official-resync-v1",
    input["expected-revision"], input["expected-active"].versionId, input["expected-active"].deploymentId,
    input["catalog-digest"], input["next-catalog-digest"], input["source-digest"], input["file-count"],
    input["update-token"], OFFICIAL_RESYNC_CONFIRMATION]));
}

/** 完全な移行素材以外は拒否し、大会・詳細対戦の索引と実ファイルを一対一で照合します。 */
export async function prepareOfficialResync(changes, revision, previous) {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)
    || !REQUIRED.every(path => typeof changes[path] === "string")) throw new Error("同期の必須JSONが不足しています。");
  const index = JSON.parse(changes[INDEX_PATH]);
  const battle = JSON.parse(changes["/data/battle-analysis/index.json"]);
  const isTournamentIndexValid = index.version === 2 && index["publish-revision"] === revision
    && Array.isArray(index.tournaments) && !!index.tournaments.length;
  if (!isTournamentIndexValid || battle.version !== 1 || !Array.isArray(battle.batches)) {
    throw new Error("同期対象の索引が不正です。");
  }
  const expected = new Set(REQUIRED);
  const tournaments = new Set();
  for (const entry of index.tournaments) {
    const id = entry?.["tournament-id"];
    const month = entry?.month;
    const path = "/data/tournaments/" + month + "/" + id + ".json";
    if (typeof id !== "string" || !ID.test(id) || tournaments.has(id)
      || typeof month !== "string" || !/^\d{4}-\d{2}$/.test(month) || entry["asset-path"] !== path) {
      throw new Error("同期大会の参照が不正です。");
    }
    tournaments.add(id);
    expected.add(path);
    expected.add("/data/admin/tournaments/" + id + ".json");
  }
  const batches = new Set();
  for (const entry of battle.batches) {
    const id = entry?.["batch-id"];
    const path = entry?.["asset-path"];
    if (typeof id !== "string" || !ID.test(id) || batches.has(id) || typeof path !== "string"
      || !/^\/data\/battle-analysis\/\d{4}-\d{2}\/[a-zA-Z0-9_-]{1,128}\.json$/.test(path)
      || !path.endsWith("/" + id + ".json") || expected.has(path)) throw new Error("同期詳細対戦の参照が不正です。");
    batches.add(id);
    expected.add(path);
  }
  const paths = Object.keys(changes);
  if (paths.length !== expected.size || paths.some(path => !expected.has(path))) throw new Error("同期JSONと索引が一致しません。");
  const result = await prepareStaticCatalog(undefined, undefined, revision, changes);
  // 移行期間の同期では既存原本を消さない。削除・開催月変更は個別照合に回します。
  if (previous) {
    const removed = Object.keys(previous.manifest).some(path => !Object.hasOwn(result.catalog.manifest, path));
    const sameHealth = previous.manifest[HEALTH]?.hash === result.catalog.manifest[HEALTH]?.hash;
    if (removed || !sameHealth) throw new Error("同期による既存ファイルの消失またはヘルス変更を検出しました。");
  }
  return result;
}
