import { validateAnalysisBatch, decryptAnalysisPayload, decodeAnalysisBatch } from "../battle-analysis/battle-analysis-codec.mjs";
import { PublicationRequestError, assertGlobalPublisher } from "../publication/publication-errors.mjs";

const V1 = "data/battle-analysis/batches.json";
const V2 = "data/battle-analysis/batches.v2.json";
const V3 = "data/battle-analysis/v3/index.json";
const V3_PREFIX = "data/battle-analysis/v3/batches/";
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const PAGE_SIZE = 200;

function normalize(value) {
  return validateAnalysisBatch(value, "", true);
}

/** 移行元の重複は同じ内容に限って統合します。後勝ちの上書きはしません。 */
export function mergeMigrationBatches(sources) {
  const byId = new Map();
  const counts = {};
  for (const [source, values] of Object.entries(sources)) {
    if (!Array.isArray(values)) throw new Error("詳細対戦の移行元が不正です。");
    const seen = new Set();
    for (const value of values) {
      const batch = normalize(value);
      const id = batch["batch-id"];
      if (seen.has(id)) throw new Error("同一移行元で投稿IDが重複しています。");
      seen.add(id);
      const previous = byId.get(id);
      if (previous && JSON.stringify(previous) !== JSON.stringify(batch)) {
        throw new PublicationRequestError("詳細対戦の同一投稿IDで内容が一致しません。", 409);
      }
      byId.set(id, batch);
    }
    counts[source] = values.length;
  }
  const batches = Array.from(byId.values()).sort((a, b) => a["batch-id"].localeCompare(b["batch-id"]));
  return { batches, counts, "event-count": batches.reduce((sum, batch) => sum + batch.events.length, 0) };
}

/** Firestore RESTの型付き値は、既存投稿で使用する型だけ許可します。 */
function decodeValue(value) {
  if (Object.hasOwn(value, "stringValue")) return value.stringValue;
  if (Object.hasOwn(value, "integerValue")) return Number(value.integerValue);
  if (Object.hasOwn(value, "arrayValue")) return (value.arrayValue.values ?? []).map(decodeValue);
  if (Object.hasOwn(value, "mapValue")) return decodeFields(value.mapValue.fields ?? {});
  throw new Error("詳細対戦のFirestoreフィールド形式が不正です。");
}

function decodeFields(fields) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}

/** スーパー管理者の認証で全件取得します。読取り専用で、削除や更新は行いません。 */
export async function loadFirestoreMigrationBatches(admin, token, projectId, fetcher = fetch) {
  assertGlobalPublisher(admin);
  const endpoint = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(projectId)
    + "/databases/(default)/documents/battle-analysis-batches";
  const query = new URLSearchParams({ pageSize: String(PAGE_SIZE), orderBy: "__name__" });
  const batches = [];
  const cursors = new Set();
  let cursor = "";
  do {
    if (cursor) query.set("pageToken", cursor);
    const response = await fetcher(endpoint + "?" + query, {
      headers: { authorization: "Bearer " + token }, cache: "no-store", redirect: "error",
    });
    if (!response.ok) throw new PublicationRequestError("Firestoreの詳細対戦投稿を取得できません。", 503);
    const page = await response.json();
    if (!page || (page.documents !== undefined && !Array.isArray(page.documents))) throw new Error("詳細対戦の一覧応答が不正です。");
    for (const document of page.documents ?? []) {
      const id = document.name?.split("/").at(-1);
      const value = decodeFields(document.fields ?? {});
      if (Object.hasOwn(value, "batch-id") && value["batch-id"] !== id) throw new Error("詳細対戦の文書IDが一致しません。");
      batches.push(normalize({ ...value, "batch-id": id }));
    }
    cursor = page.nextPageToken ?? "";
    if (typeof cursor !== "string" || cursors.has(cursor)) throw new Error("詳細対戦の取得位置が不正です。");
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return batches;
}

/** 旧v1は全件暗号化、v2は投稿IDごとの暗号化。欠損・破損は空データにしません。 */
export async function decodeLegacyBattleArchive(archive, version, keys) {
  if (archive?.version !== version) throw new Error("詳細対戦アーカイブのバージョンが不正です。");
  if (version === 1) {
    const plain = await decryptAnalysisPayload(archive["private-data"], keys);
    if (!Array.isArray(plain?.batches)) throw new Error("旧詳細対戦アーカイブが不正です。");
    return plain.batches.map(normalize);
  }
  if (version !== 2 || !archive.batches || typeof archive.batches !== "object" || Array.isArray(archive.batches)) {
    throw new Error("詳細対戦v2アーカイブが不正です。");
  }
  const batches = [];
  for (const [id, entry] of Object.entries(archive.batches)) {
    if (!ID.test(id) || typeof entry?.["created-at"] !== "string") throw new Error("詳細対戦v2の投稿参照が不正です。");
    const batch = normalize(await decryptAnalysisPayload(entry["private-data"], keys));
    if (batch["batch-id"] !== id || batch["created-at"] !== entry["created-at"]) throw new Error("詳細対戦v2の投稿参照が一致しません。");
    batches.push(batch);
  }
  return batches;
}

async function readOptionalArchive(bucket, key, version, keys) {
  const object = await bucket.get(key);
  return object ? { present: true, batches: await decodeLegacyBattleArchive(await object.json(), version, keys) }
    : { present: false, batches: [] };
}

/** v3の未登録原本も列挙して救済します。indexの参照欠落・不正なファイルは停止条件です。 */
async function readV3(bucket, keys) {
  const indexObject = await bucket.get(V3);
  const index = indexObject ? await indexObject.json() : null;
  const indexed = index?.["batch-ids"] ?? [];
  const valid = !indexObject || (index?.version === 1 && Array.isArray(indexed)
    && new Set(indexed).size === indexed.length && indexed.every(id => typeof id === "string" && ID.test(id)));
  if (!valid) throw new Error("詳細対戦v3一覧が不正です。");
  const ids = new Set();
  const cursors = new Set();
  let cursor;
  do {
    const page = await bucket.list({ prefix: V3_PREFIX, ...(cursor ? { cursor } : {}) });
    for (const object of page.objects) {
      const id = object.key.slice(V3_PREFIX.length, -5);
      if (!object.key.startsWith(V3_PREFIX) || !object.key.endsWith(".json") || !ID.test(id) || ids.has(id)) {
        throw new Error("詳細対戦v3の原本パスが不正です。");
      }
      ids.add(id);
    }
    cursor = page.truncated ? page.cursor : undefined;
    if (page.truncated && (!cursor || cursors.has(cursor))) throw new Error("詳細対戦v3の取得位置が不正です。");
    if (cursor) cursors.add(cursor);
  } while (cursor);
  if (indexed.some(id => !ids.has(id))) throw new Error("詳細対戦v3の原本が不足しています。");
  const batches = [];
  for (const id of ids) {
    const object = await bucket.get(V3_PREFIX + id + ".json");
    if (!object) throw new Error("詳細対戦v3の原本が不足しています。");
    batches.push(await decodeAnalysisBatch(await object.json(), id, keys));
  }
  return { present: !!indexObject || !!ids.size, batches, "unindexed-count": ids.size - indexed.length };
}

/** 全保存先を取得して厳密統合。存在しないアーカイブと空アーカイブを区別します。 */
export async function loadBattleMigrationSources(bucket, keys, loadFirestore, runStage = (_stage, operation) => operation()) {
  if (!bucket) throw new Error("詳細対戦の移行元R2が設定されていません。");
  // 読取り・復号・統合の失敗箇所を呼び出し元の安全な診断に伝えます。
  const v1 = await runStage("r2-v1", () => readOptionalArchive(bucket, V1, 1, keys));
  const v2 = await runStage("r2-v2", () => readOptionalArchive(bucket, V2, 2, keys));
  const v3 = await runStage("r2-v3", () => readV3(bucket, keys));
  const firestore = await runStage("firestore", loadFirestore);
  const merged = await runStage("merge", () => mergeMigrationBatches({ "r2-v1": v1.batches, "r2-v2": v2.batches, "r2-v3": v3.batches, firestore }));
  return { ...merged, "archive-present": { "r2-v1": v1.present, "r2-v2": v2.present, "r2-v3": v3.present },
    "unindexed-count": v3["unindexed-count"] };
}
