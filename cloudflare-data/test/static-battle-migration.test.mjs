import test from "node:test";
import assert from "node:assert/strict";
import { encryptAnalysisBatch } from "../battle-analysis/battle-analysis-codec.mjs";
import { decodeLegacyBattleArchive, loadBattleMigrationSources, loadFirestoreMigrationBatches, mergeMigrationBatches } from "../legacy/static-battle-migration.mjs";

const keys = { "active-key-id": "general", keys: { general: Buffer.alloc(32, 5).toString("base64") } };
const ROOT = "data/battle-analysis/";
const createdAt = "2026-11-26T00:00:00Z";
function batch(id) {
  return { version: 1, "batch-id": id, "owner-id": "user",
    "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] }, "right-bey": { parts: ["Bl-B", "Ra-B", "Bi-B"] },
    events: Array.from({ length: 50 }, () => ({ side: "left", finish: "spin" })), "created-at": createdAt };
}

/** 旧v1の一括暗号化を再現します。実際の秘密鍵やデータは使用しません。 */
async function v1(batches) {
  const raw = await crypto.subtle.importKey("raw", Buffer.from(keys.keys.general, "base64"), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, raw, new TextEncoder().encode(JSON.stringify({ batches })));
  return { version: 1, "private-data": { "key-id": "general", iv: Buffer.from(iv).toString("base64"), ciphertext: Buffer.from(data).toString("base64") } };
}

async function v2(batches) {
  const entries = await Promise.all(batches.map(async value => [value["batch-id"], {
    "created-at": value["created-at"], "private-data": JSON.parse(await encryptAnalysisBatch(value, keys))["private-data"],
  }]));
  return { version: 2, batches: Object.fromEntries(entries) };
}

function mockBucket(objects) {
  return {
    async get(key) { return objects.has(key) ? { async json() { return structuredClone(objects.get(key)); } } : null; },
    async list({ prefix, cursor }) {
      const matches = Array.from(objects.keys()).filter(key => key.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const next = start + 1;
      return { objects: matches.slice(start, next).map(key => ({ key })), truncated: next < matches.length, cursor: String(next) };
    },
    async put() { assert.fail("移行元への書き込み禁止"); },
    async delete() { assert.fail("移行元の削除禁止"); },
  };
}

test("v1・v2・v3・Firestoreの投稿を完全一致で統合し、v3一覧外の原本も回収する", async () => {
  const a = batch("a"), b = batch("b"), c = batch("c"), d = batch("d");
  const objects = new Map([
    [ROOT + "batches.json", await v1([a])],
    [ROOT + "batches.v2.json", await v2([a, b])],
    [ROOT + "v3/index.json", { version: 1, "batch-ids": ["b"] }],
    [ROOT + "v3/batches/b.json", JSON.parse(await encryptAnalysisBatch(b, keys))],
    [ROOT + "v3/batches/c.json", JSON.parse(await encryptAnalysisBatch(c, keys))],
  ]);
  const result = await loadBattleMigrationSources(mockBucket(objects), keys, async () => [a, d]);
  assert.deepEqual(result.batches, [a, b, c, d]);
  assert.deepEqual(result.counts, { "r2-v1": 1, "r2-v2": 2, "r2-v3": 2, firestore: 2 });
  assert.deepEqual(result["archive-present"], { "r2-v1": true, "r2-v2": true, "r2-v3": true });
  assert.equal(result["event-count"], 200);
  assert.equal(result["unindexed-count"], 1);
});

test("同一IDの内容不一致・同一ソース内の重複を拒否する", () => {
  const a = batch("a");
  const changed = structuredClone(a);
  changed.events[49].finish = "burst";
  assert.throws(() => mergeMigrationBatches({ firestore: [a], "r2-v2": [changed] }), { status: 409 });
  assert.throws(() => mergeMigrationBatches({ firestore: [a, a] }), /重複/);
});

test("v2の投稿ID・日時不一致、暗号文破損を拒否する", async () => {
  const archive = await v2([batch("a")]);
  const wrong = { version: 2, batches: { b: archive.batches.a } };
  await assert.rejects(() => decodeLegacyBattleArchive(wrong, 2, keys), /一致/);
  archive.batches.a["created-at"] = "2026-11-01T00:00:00Z";
  await assert.rejects(() => decodeLegacyBattleArchive(archive, 2, keys), /一致/);
  archive.batches.a["private-data"].ciphertext = "AAAA";
  await assert.rejects(() => decodeLegacyBattleArchive(archive, 2, keys));
});

test("欠落アーカイブを区別し、v3参照先の欠落は停止する", async () => {
  const objects = new Map();
  const result = await loadBattleMigrationSources(mockBucket(objects), keys, async () => []);
  assert.deepEqual(result["archive-present"], { "r2-v1": false, "r2-v2": false, "r2-v3": false });
  objects.set(ROOT + "v3/index.json", { version: 1, "batch-ids": ["a"] });
  await assert.rejects(() => loadBattleMigrationSources(mockBucket(objects), keys, async () => []), /不足/);
});

function firestoreValue(value) {
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "number") return { integerValue: String(value) };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key, val]) => [key, firestoreValue(val)])) } };
}
function firestoreDoc(value) {
  const { "batch-id": id, ...fields } = value;
  return { name: "projects/test/databases/(default)/documents/battle-analysis-batches/" + id,
    fields: firestoreValue(fields).mapValue.fields };
}

test("Firestoreはスーパー管理者限定で全ページ読み取り、書き込みは行わない", async () => {
  let calls = 0;
  const fetcher = async (url, options) => {
    assert.equal(new URL(url).hostname, "firestore.googleapis.com");
    assert.equal(options.headers.authorization, "Bearer token");
    assert.equal(new URL(url).searchParams.get("pageToken"), calls ? "next" : null);
    assert.equal(options.method, undefined);
    const doc = firestoreDoc(batch(calls++ ? "b" : "a"));
    return Response.json({ documents: [doc], ...(calls === 1 ? { nextPageToken: "next" } : {}) });
  };
  await assert.rejects(() => loadFirestoreMigrationBatches({ uid: "normal", role: "admin" }, "token", "test", fetcher), { status: 403 });
  assert.equal(calls, 0);
  assert.deepEqual(await loadFirestoreMigrationBatches({ uid: "super", role: "super-admin" }, "token", "test", fetcher), [batch("a"), batch("b")]);
  assert.equal(calls, 2);
});

test("移行元ごとの読み取り・復号・統合を固定工程で実行する", async () => {
  const stages = [];
  await loadBattleMigrationSources(mockBucket(new Map()), keys, async () => [], async (stage, operation) => {
    stages.push(stage);
    return operation();
  });
  assert.deepEqual(stages, ["r2-v1", "r2-v2", "r2-v3", "firestore", "merge"]);
});
