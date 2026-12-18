import { createHash } from "node:crypto";
import { sha256Hex } from "../../../packages/shared/src/sha256-hex.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { hasOperationDigest, hasOperationUuid } from "../operation-plan-values.mjs";

test("operation tokens keep the previous UUID and canonical lowercase digest formats", () => {
  assert.equal(hasOperationUuid("12345678-abcd-ABCD-0000-123456789abc"), true);
  assert.equal(hasOperationUuid("12345678abcdABCD0000123456789abc"), false);
  assert.equal(hasOperationUuid(""), false);
  assert.equal(hasOperationDigest("a".repeat(64)), true);
  assert.equal(hasOperationDigest("A".repeat(64)), false);
  assert.equal(hasOperationDigest("f".repeat(63)), false);
});

test("形式の判定は署名・配信・移行を開始せず、長さと文字種の従来条件を保つ", () => {
  const digest = "0123456789abcdef".repeat(4);
  for (const value of [digest, digest.toUpperCase(), digest.slice(1), digest + "0", "a".repeat(63) + "g", "", undefined, null, 42]) {
    assert.equal(hasOperationDigest(value), /^[a-f0-9]{64}$/.test(value));
  }
  const uuid = "01234567-abcd-0000-ffff-123456789abc";
  for (const value of [uuid, uuid.toUpperCase(), uuid.slice(1), uuid.replaceAll("-", ""), "", undefined, null, 42]) {
    assert.equal(hasOperationUuid(value), /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value));
  }
});

test("SHA-256の共通処理はUTF-8、空、部分バイト列で以前と同じ小文字16進値を返す", async () => {
  const inputs = [
    new TextEncoder().encode(""),
    new TextEncoder().encode("合成の大会A/B/C"),
    Uint8Array.of(255, 0, 13, 128, 69).subarray(1, 4),
  ];
  for (const bytes of inputs) {
    assert.equal(await sha256Hex(bytes), createHash("sha256").update(bytes).digest("hex"));
  }
});
