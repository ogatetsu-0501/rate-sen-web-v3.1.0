import assert from "node:assert/strict";
import { test } from "node:test";
import { OPERATIONS_API_ROOT, OPERATION_PATHS, OPERATION_SUFFIXES } from "../operation-paths.mjs";

test("operation CLI suffixes and Worker routes keep the compatible URLs", () => {
  assert.equal(OPERATIONS_API_ROOT, "/api/preview");
  assert.deepEqual(OPERATION_PATHS, {
    officialBootstrap: "/api/preview/static-migration/official-bootstrap",
    verify: "/api/preview/static-migration/verify",
    officialResync: "/api/preview/static/official-resync",
    officialResyncReceipt: "/api/preview/static/official-resync/receipt",
    officialResyncReconcile: "/api/preview/static/official-resync/reconcile",
    codeUpdate: "/api/preview/static/code-update",
    codeUpdateBase: "/api/preview/static/code-update/base",
    codeUpdateReceipt: "/api/preview/static/code-update/receipt",
    codeUpdateReconcile: "/api/preview/static/code-update/reconcile",
    authActivation: "/api/preview/static/auth-activation",
    writerSecretUpdate: "/api/preview/static/writer-secret-update",
    r2Retirement: "/api/preview/static/r2-retirement",
    retiredRatingSchema: "/api/preview/static/rating-schema",
  });
  for (const [name, path] of Object.entries(OPERATION_SUFFIXES)) {
    assert.equal(OPERATIONS_API_ROOT + path, OPERATION_PATHS[name]);
  }
});
