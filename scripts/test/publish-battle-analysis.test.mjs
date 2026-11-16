import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import {
  assertValidBatch,
  canonicalJson,
  decryptArchive,
  encryptArchive,
  sha256,
  validateArchiveBatches,
} from "../publish-battle-analysis.mjs";

/** Firestoreから読み込む50件以上のテスト投稿を用意します。 */
function makeBatch(id = "batch-a") {
  return {
    version: 1,
    "batch-id": id,
    "owner-id": "test-user",
    "created-at": "2026-11-16T01:00:00Z",
    "left-bey": { parts: ["blade", "ratchet", "bit"] },
    "right-bey": { parts: ["other-blade", "other-ratchet", "other-bit"] },
    events: Array.from({ length: 50 }, () => ({ side: "left", finish: "spin" })),
  };
}

test("投稿の勝敗・決まり手・50件未満を検証する", () => {
  assert.doesNotThrow(() => assertValidBatch(makeBatch()));
  const invalid = makeBatch();
  invalid.events = [{ side: "left", finish: "spin" }];
  assert.throws(() => assertValidBatch(invalid), /有効な詳細対戦投稿/);
  const invalidFinish = makeBatch();
  invalidFinish.events[0] = { side: "right", finish: "invalid" };
  assert.throws(() => assertValidBatch(invalidFinish), /有効な詳細対戦投稿/);
});

test("暗号化JSONの復号結果が元の投稿と完全一致する", () => {
  const key = randomBytes(32).toString("base64");
  const original = { batches: [makeBatch()] };
  const archive = encryptArchive(original, "test-key", key);
  assert.equal(archive["private-data"]["key-id"], "test-key");
  assert.deepEqual(decryptArchive(archive, key), original);
  assert.equal(validateArchiveBatches(archive, { "test-key": key }).size, 1);
});

test("復号鍵の不一致や暗号文の改ざんを拒否する", () => {
  const key = randomBytes(32).toString("base64");
  const archive = encryptArchive({ batches: [makeBatch()] }, "test-key", key);
  assert.throws(
    () => validateArchiveBatches(archive, { "test-key": randomBytes(32).toString("base64") }),
  );
  const corrupted = structuredClone(archive);
  corrupted["private-data"].ciphertext =
    Buffer.from("tampered-record").toString("base64");
  assert.throws(() => decryptArchive(corrupted, key));
});

test("投稿IDの重複を拒否し、内容の同値判定ではキーの順序を無視する", () => {
  const key = randomBytes(32).toString("base64");
  const archive = encryptArchive({ batches: [makeBatch(), makeBatch()] }, "test-key", key);
  assert.throws(() => validateArchiveBatches(archive, { "test-key": key }), /重複/);
  assert.equal(canonicalJson({ b: 1, a: [2, 3] }), canonicalJson({ a: [2, 3], b: 1 }));
  assert.notEqual(canonicalJson({ b: 2 }), canonicalJson({ b: 1 }));
});

test("公開JSONのSHA-256はアップロードした内容を一意に識別する", () => {
  const data = Buffer.from('{"version":1}\n');
  assert.equal(sha256(data).length, 64);
  assert.notEqual(sha256(data), sha256(Buffer.from('{"version":2}\n')));
});
