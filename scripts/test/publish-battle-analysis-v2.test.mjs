import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { encryptArchive } from "../publish-battle-analysis.mjs";
import {
  validateV2Archive,
  mergeV2Archive,
} from "../publish-battle-analysis-v2.mjs";

/** 毎回同じ本番鍵を使わず、テスト用のランダム鍵を作成します。 */
const keyId = "test-private";
function keyMaterial() {
  const secret = randomBytes(32).toString("base64");
  return { secret, keys: { [keyId]: secret } };
}

function batch(id) {
  return {
    version: 1,
    "batch-id": id,
    "owner-id": "test-user",
    "created-at": "2026-11-17T00:00:00Z",
    "left-bey": { parts: ["1", "2", "3"] },
    "right-bey": { parts: ["4", "5", "6"] },
    events: Array.from({ length: 50 }, () => ({ side: "left", finish: "spin" })),
  };
}

function entry(data, secret) {
  return {
    "created-at": data["created-at"],
    "private-data": encryptArchive(data, keyId, secret)["private-data"],
  };
}

test("既存v2暗号文を維持して未公開投稿だけ追加する", () => {
  const { secret, keys } = keyMaterial();
  const oldBatch = batch("batch-a");
  const newBatch = batch("batch-b");
  const originalEntry = entry(oldBatch, secret);
  const archive = { version: 2, batches: { "batch-a": originalEntry } };
  const result = mergeV2Archive(
    archive, [{ batch: oldBatch }, { batch: newBatch }], keyId, secret, keys,
  );
  assert.equal(result.addedCount, 1);
  assert.equal(result.batchCount, 2);
  assert.deepEqual(result.archive.batches["batch-a"], originalEntry);
  assert.deepEqual(validateV2Archive(result.archive, keys).get("batch-b"), newBatch);
});

test("同じIDの違う投稿を上書きしない", () => {
  const { secret, keys } = keyMaterial();
  const oldBatch = batch("batch-a");
  const changed = structuredClone(oldBatch);
  changed.events[0] = { side: "right", finish: "extreme" };
  const archive = { version: 2, batches: { "batch-a": entry(oldBatch, secret) } };
  assert.throws(() => mergeV2Archive(
    archive, [{ batch: changed }], keyId, secret, keys,
  ), /異なり/);
});

test("既存投稿が一致するとき再暗号化しない", () => {
  const { secret, keys } = keyMaterial();
  const oldBatch = batch("batch-a");
  const originalEntry = entry(oldBatch, secret);
  const archive = { version: 2, batches: { "batch-a": originalEntry } };
  const result = mergeV2Archive(
    archive, [{ batch: oldBatch }], keyId, secret, keys,
  );
  assert.equal(result.addedCount, 0);
  assert.deepEqual(result.archive.batches["batch-a"], originalEntry);
});

test("暗号文の改ざんを検出する", () => {
  const { secret, keys } = keyMaterial();
  const corrupted = entry(batch("batch-a"), secret);
  corrupted["private-data"].ciphertext = Buffer.from("tampered").toString("base64");
  const archive = { version: 2, batches: { "batch-a": corrupted } };
  assert.throws(() => validateV2Archive(archive, keys));
});

test("公開メタデータと中身の投稿IDが不一致なら停止する", () => {
  const { secret, keys } = keyMaterial();
  const archive = { version: 2, batches: { "wrong-id": entry(batch("batch-a"), secret) } };
  assert.throws(() => validateV2Archive(archive, keys), /一致/);
});
