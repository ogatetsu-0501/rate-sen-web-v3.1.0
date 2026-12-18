import { validateAnalysisBatch, encryptAnalysisBatch, decodeAnalysisBatch } from "../battle-analysis/battle-analysis-codec.mjs";
export { validateAnalysisBatch, encryptAnalysisBatch, decodeAnalysisBatch, decryptAnalysisPayload, loadAnalysisKeys } from "../battle-analysis/battle-analysis-codec.mjs";
import { PublicationRequestError } from "../publication/publication-errors.mjs";

const ROOT = "data/battle-analysis/v3/";
const INDEX = ROOT + "index.json";
const PREFIX = ROOT + "batches/";
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const MAX_INDEX_RETRIES = 4;
const JSON_METADATA = { contentType: "application/json" };
async function readBatch(bucket, id, keys) {
  const object = await bucket.get(PREFIX + id + ".json");
  if (!object) throw new PublicationRequestError("詳細対戦原本が不足しています。", 503);
  return decodeAnalysisBatch(await object.json(), id, keys);
}

/** 一覧にはランダムな投稿IDだけを保持し、所有者・対戦結果を平文にしません。 */
async function readIndex(bucket, allowMissing) {
  const object = await bucket.get(INDEX);
  if (!object) {
    if (allowMissing) return { ids: [], etag: null };
    throw new PublicationRequestError("詳細対戦分析の初回移行が完了していません。", 503);
  }
  const index = await object.json();
  const ids = index["batch-ids"];
  const valid = index.version === 1 && Array.isArray(ids) && !!object.etag
    && new Set(ids).size === ids.length && ids.every(id => typeof id === "string" && ID.test(id));
  if (!valid) throw new PublicationRequestError("詳細対戦一覧が不正です。", 503);
  return { ids, etag: object.etag };
}

/** 一覧の条件付き更新で同時投稿の欠落を防ぎます。別投稿は競合しても安全に再試行します。 */
async function appendIndex(bucket, head, id, isImport) {
  for (let attempt = 0; attempt < MAX_INDEX_RETRIES; attempt++) {
    if (head.ids.includes(id)) return;
    const onlyIf = head.etag ? { etagMatches: head.etag } : { etagDoesNotMatch: "*" };
    const result = await bucket.put(INDEX, JSON.stringify({ version: 1, "batch-ids": head.ids.concat(id) }), {
      onlyIf, httpMetadata: { ...JSON_METADATA, cacheControl: "no-store" },
    });
    if (result) return;
    head = await readIndex(bucket, isImport);
  }
  throw new PublicationRequestError("別の投稿と競合しました。同じ下書きを再送してください。", 409);
}

/** 原本を先に保存し、最後に一覧へ追加します。失敗した場合も同じIDで再送できます。 */
export async function saveAnalysisBatch(bucket, value, uid, keys, isImport = false) {
  const batch = validateAnalysisBatch(value, uid, isImport);
  if (!bucket) throw new PublicationRequestError("詳細対戦分析の保存先が未設定です。", 503);
  const head = await readIndex(bucket, isImport);
  const id = batch["batch-id"];
  const result = await bucket.put(PREFIX + id + ".json", await encryptAnalysisBatch(batch, keys), {
    onlyIf: { etagDoesNotMatch: "*" },
    httpMetadata: { ...JSON_METADATA, cacheControl: "public, max-age=31536000, immutable" },
  });
  if (!result) {
    const existing = await readBatch(bucket, id, keys);
    if (JSON.stringify(existing) !== JSON.stringify(batch)) {
      throw new PublicationRequestError("同じ投稿IDに異なる内容が保存されています。", 409);
    }
  }
  await appendIndex(bucket, head, id, isImport);
  return batch;
}
