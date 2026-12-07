import test from "node:test";
import assert from "node:assert/strict";
import { assertScopedDeploymentAccess } from "../legacy/publication-deployment.mjs";

test("通常管理者は自分の確定候補のみ配信できる", () => {
  const head = { record: { "scoped-publisher-uid": "owner" } };
  assert.doesNotThrow(() => assertScopedDeploymentAccess({ uid: "owner", role: "admin" }, head));
  assert.throws(() => assertScopedDeploymentAccess({ uid: "other", role: "admin" }, head), { status: 403 });
  assert.throws(() => assertScopedDeploymentAccess({ uid: "owner", role: "admin" }, { record: {} }), { status: 403 });
  assert.doesNotThrow(() => assertScopedDeploymentAccess({ uid: "other", role: "super-admin" }, head));
});
