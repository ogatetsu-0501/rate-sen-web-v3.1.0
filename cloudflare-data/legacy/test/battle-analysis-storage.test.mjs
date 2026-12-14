import test from "node:test";
import assert from "node:assert/strict";
import { saveAnalysisBatch, validateAnalysisBatch } from "../battle-analysis-storage.mjs";

const root = "data/battle-analysis/v3/";
const indexKey = root + "index.json";
const keys = { "active-key-id": "test", keys: { test: Buffer.alloc(32, 17).toString("base64") } };
const ids = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
function batch(id = ids[0]) {
  return { version: 1, "batch-id": id, "owner-id": "private-owner",
    "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] }, "right-bey": { parts: ["Bl-B", "Ra-B", "Bi-B"] },
    events: Array.from({ length: 50 }, () => ({ side: "left", finish: "spin" })),
    "created-at": "2026-11-26T00:00:00Z" };
}

// ETag条件付きPUTを実際のR2と同じように模擬します。
function setup() {
  let sequence = 0;
  const objects = new Map();
  const bucket = {
    async get(path) {
      const item = objects.get(path);
      return item ? { etag: item.etag, async json() { return JSON.parse(item.text); } } : null;
    },
    async put(path, text, options) {
      const old = objects.get(path);
      if (options?.onlyIf?.etagDoesNotMatch === "*" && old) return null;
      if (options?.onlyIf?.etagMatches && old?.etag !== options.onlyIf.etagMatches) return null;
      const etag = String(++sequence);
      objects.set(path, { text, etag, metadata: options?.httpMetadata });
      return { etag };
    },
  };
  return { bucket, objects };
}

test("未移行の通常投稿は拒否し、原本を生成しない", async () => {
  const { bucket, objects } = setup();
  await assert.rejects(() => saveAnalysisBatch(bucket, batch(), "private-owner", keys), { status: 503 });
  assert.equal(objects.size, 0);
});

test("移行後の投稿は暗号化済みJSONとID一覧だけを保存する", async () => {
  const { bucket, objects } = setup();
  const legacy = batch("legacy-id");
  await saveAnalysisBatch(bucket, legacy, "admin", keys, true);
  const saved = await saveAnalysisBatch(bucket, batch(), "private-owner", keys);
  assert.deepEqual(saved, batch());
  const index = JSON.parse(objects.get(indexKey).text);
  assert.deepEqual(index, { version: 1, "batch-ids": ["legacy-id", ids[0]] });
  const path = root + "batches/" + ids[0] + ".json";
  const item = objects.get(path);
  assert.equal(item.metadata.cacheControl, "public, max-age=31536000, immutable");
  assert.equal(objects.get(indexKey).metadata.cacheControl, "no-store");
  assert.equal(item.text.includes("private-owner"), false);
  assert.equal(item.text.includes("Bl-A"), false);
  const data = JSON.parse(item.text)["private-data"];
  const key = await crypto.subtle.importKey("raw", Buffer.from(keys.keys.test, "base64"), "AES-GCM", false, ["decrypt"]);
  const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Buffer.from(data.iv, "base64") }, key, Buffer.from(data.ciphertext, "base64"));
  assert.deepEqual(JSON.parse(new TextDecoder().decode(bytes)), batch());
  // 同じ内容の再送は元ファイル・一覧を変更しません。
  const before = structuredClone(objects);
  await saveAnalysisBatch(bucket, batch(), "private-owner", keys);
  assert.deepEqual(objects, before);
  const changed = batch();
  changed.events[0].finish = "burst";
  await assert.rejects(() => saveAnalysisBatch(bucket, changed, "private-owner", keys), { status: 409 });
  assert.deepEqual(objects, before);
});

test("同時投稿でも両方のIDが残る", async () => {
  const { bucket, objects } = setup();
  await saveAnalysisBatch(bucket, batch("legacy-id"), "admin", keys, true);
  await Promise.all(ids.map(id => saveAnalysisBatch(bucket, batch(id), "private-owner", keys)));
  assert.deepEqual(new Set(JSON.parse(objects.get(indexKey).text)["batch-ids"]), new Set(["legacy-id", ...ids]));
});

test("原本保存後の一覧更新失敗は同一IDの再送で復旧する", async () => {
  const { bucket, objects } = setup();
  await saveAnalysisBatch(bucket, batch("legacy-id"), "admin", keys, true);
  const failing = { get: bucket.get, async put(path, text, options) {
    if (path === indexKey) return null;
    return bucket.put(path, text, options);
  } };
  await assert.rejects(() => saveAnalysisBatch(failing, batch(), "private-owner", keys), { status: 409 });
  assert.deepEqual(JSON.parse(objects.get(indexKey).text)["batch-ids"], ["legacy-id"]);
  const original = objects.get(root + "batches/" + ids[0] + ".json");
  await saveAnalysisBatch(bucket, batch(), "private-owner", keys);
  assert.deepEqual(objects.get(root + "batches/" + ids[0] + ".json"), original);
  assert.deepEqual(JSON.parse(objects.get(indexKey).text)["batch-ids"], ["legacy-id", ids[0]]);
});

test("他人の所有者ID・後半の不正シュート・任意パスを拒否する", () => {
  assert.throws(() => validateAnalysisBatch(batch(), "another"), { status: 400 });
  const invalid = batch();
  invalid.events[49].finish = "unknown";
  assert.throws(() => validateAnalysisBatch(invalid, "private-owner"), { status: 400 });
  assert.throws(() => validateAnalysisBatch(batch("../other"), "private-owner", true), { status: 400 });
});

test("詳細対戦の投稿・取込ともに記録数50〜500件の範囲を維持する", () => {
  for (const isImport of [false, true]) {
    for (const count of [49, 50, 500, 501]) {
      const input = { ...batch(), events: Array.from({ length: count }, () => ({ side: "left", finish: "spin" })) };
      if (count === 50 || count === 500) {
        assert.deepEqual(validateAnalysisBatch(input, "private-owner", isImport), input);
      } else {
        assert.throws(() => validateAnalysisBatch(input, "private-owner", isImport), { status: 400 });
      }
    }
  }
});
