import { validateAnalysisBatch, encryptAnalysisBatch, decodeAnalysisBatch } from "./battle-analysis-codec.mjs";
import { readStaticJson, publishStaticUpdate } from "../publication/static-update.mjs";
import { PublicationRequestError } from "../publication/publication-errors.mjs";

export const BATTLE_INDEX = "/data/battle-analysis/index.json";
const ROOT = "/data/battle-analysis/";
const ID = /^[a-zA-Z0-9_-]{1,128}$/;

function batchPath(batch) {
  const month = new Date(batch["created-at"]).toISOString().slice(0, 7);
  return ROOT + month + "/" + batch["batch-id"] + ".json";
}

function validIndexEntry(entry) {
  if (!entry || typeof entry["batch-id"] !== "string" || !ID.test(entry["batch-id"])) return false;
  const path = entry["asset-path"];
  const match = typeof path === "string" && /^\/data\/battle-analysis\/\d{4}-(?:0[1-9]|1[0-2])\/([a-zA-Z0-9_-]{1,128})\.json$/.exec(path);
  return !!match && match[1] === entry["batch-id"] && Object.keys(entry).length === 2;
}

export function validateBattleIndex(index, catalog) {
  const entries = index?.batches;
  const valid = index?.version === 1 && Array.isArray(entries)
    && entries.every(entry => validIndexEntry(entry) && Object.hasOwn(catalog.manifest, entry["asset-path"]))
    && new Set(entries.map(entry => entry["batch-id"])).size === entries.length;
  if (!valid) throw new PublicationRequestError("詳細対戦一覧が不正です。", 503);
  // 一覧にない投稿が紛れ込んでいる場合も確定を中止する。
  const paths = Object.keys(catalog.manifest).filter(path => path.startsWith(ROOT) && path !== BATTLE_INDEX);
  if (paths.length !== entries.length) throw new PublicationRequestError("詳細対戦一覧と投稿JSONが一致しません。", 503);
  return entries;
}

/** 旧投稿の移行で使う新形式。空の場合も一覧を作成する。 */
export async function buildStaticBattleChanges(values, keys) {
  if (!Array.isArray(values)) throw new PublicationRequestError("詳細対戦移行データが不正です。");
  const byId = new Map();
  const changes = {};
  for (const value of values) {
    const batch = validateAnalysisBatch(value, "", true);
    const id = batch["batch-id"];
    if (byId.has(id)) {
      if (JSON.stringify(byId.get(id)) !== JSON.stringify(batch)) throw new PublicationRequestError("同一投稿IDの内容が一致しません。", 409);
      continue;
    }
    byId.set(id, batch);
    changes[batchPath(batch)] = await encryptAnalysisBatch(batch, keys);
  }
  changes[BATTLE_INDEX] = JSON.stringify({ version: 1, batches: Array.from(byId.values(), batch => ({
    "batch-id": batch["batch-id"], "asset-path": batchPath(batch),
  })) });
  return changes;
}

/** 通常投稿は本人のUUIDで追記し、同一IDの再送は既存JSONを照合する。 */
export async function publishStaticBattleBatch(env, uid, value, keys, operations) {
  const batch = validateAnalysisBatch(value, uid);
  const id = batch["batch-id"];
  return publishStaticUpdate(env, uid, id, null, async catalog => {
    if (!Object.hasOwn(catalog.manifest, BATTLE_INDEX)) throw new PublicationRequestError("詳細対戦分析の移行が完了していません。", 503);
    const index = await readStaticJson(env.STATIC_ASSETS, catalog, BATTLE_INDEX);
    const entries = validateBattleIndex(index, catalog);
    const existing = entries.find(entry => entry["batch-id"] === id);
    if (existing) {
      const stored = await readStaticJson(env.STATIC_ASSETS, catalog, existing["asset-path"]);
      const previous = await decodeAnalysisBatch(stored, id, keys);
      if (JSON.stringify(previous) !== JSON.stringify(batch)) throw new PublicationRequestError("同じ投稿IDに異なる内容があります。", 409);
      return { value: previous };
    }
    const path = batchPath(batch);
    const changes = {
      [path]: await encryptAnalysisBatch(batch, keys),
      [BATTLE_INDEX]: JSON.stringify({ version: 1, batches: entries.concat({ "batch-id": id, "asset-path": path }) }),
    };
    return { changes, value: batch };
  }, operations);
}
