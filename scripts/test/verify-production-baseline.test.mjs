import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { verifyProductionBaseline } from "../verify-production-baseline.mjs";

// 実環境の資格情報・原本は使わず、配信前後の記録を合成します。
function fixture() {
  const bundle = Buffer.from("export default {};");
  const active = { versionId: "11111111-1111-1111-1111-111111111111", deploymentId: "22222222-2222-2222-2222-222222222222" };
  const previous = { versionId: "33333333-3333-3333-3333-333333333333", deploymentId: "44444444-4444-4444-4444-444444444444" };
  const verified = { status: "verified", revision: 4, "catalog-digest": "a".repeat(64), "file-count": 43, active };
  return {
    sourceCommit: "355f98365539591875689df7bc117b64f4b8ad3d", isClean: true, bundle,
    plan: { version: 1, "expected-revision": 4, "expected-active": previous, "catalog-digest": verified["catalog-digest"], "code-digest": createHash("sha256").update(bundle).digest("hex"), "code-size": bundle.length },
    verified, backup: structuredClone(verified),
    preflight: { status: "inspected", blockers: [], active: structuredClone(active), "static-catalog-revision": 4, "public-index-revision": 4, "coordinator-present": true, "static-assets-present": true, "legacy-freeze-configured": true, "auth-feature-enabled": true },
  };
}

test("作業ツリー・コード・公開版・退避・事前点検が一致する場合だけ成功する", () => {
  const result = verifyProductionBaseline(fixture());
  assert.equal(result.status, "verified");
  assert.deepEqual(result.blockers, []);
  assert.equal(result["file-count"], 43);
});

test("未コミット変更や別コミットを拒否する", () => {
  for (const patch of [{ isClean: false }, { sourceCommit: "other" }]) {
    const result = verifyProductionBaseline({ ...fixture(), ...patch });
    assert.equal(result.status, "blocked");
    assert.ok(result.blockers.includes("source-not-clean-baseline"));
  }
});

test("コード・退避・配信版の不一致を拒否する", () => {
  const input = fixture();
  input.bundle = Buffer.from("different");
  input.backup["file-count"] = 42;
  input.preflight.active.versionId = "55555555-5555-5555-5555-555555555555";
  const result = verifyProductionBaseline(input);
  assert.equal(result.status, "blocked");
  assert.deepEqual(result.blockers, ["code-digest-mismatch", "published-backup-mismatch", "preflight-not-ready-or-version-changed"]);
});

test("認証未切替・排他未設定・欠損した照合記録を拒否する", () => {
  const input = fixture();
  input.preflight["auth-feature-enabled"] = false;
  input.preflight["coordinator-present"] = false;
  input.verified = null;
  const result = verifyProductionBaseline(input);
  assert.equal(result.status, "blocked");
  assert.ok(result.blockers.includes("published-backup-mismatch"));
  assert.ok(result.blockers.includes("preflight-not-ready-or-version-changed"));
});

test("文字列falseなど型が違う設定値を有効と誤認しない", () => {
  const input = fixture();
  input.preflight["auth-feature-enabled"] = "false";
  const result = verifyProductionBaseline(input);
  assert.equal(result.status, "blocked");
  assert.ok(result.blockers.includes("preflight-not-ready-or-version-changed"));
});
