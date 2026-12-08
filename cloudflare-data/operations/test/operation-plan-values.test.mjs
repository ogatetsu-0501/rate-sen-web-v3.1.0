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
