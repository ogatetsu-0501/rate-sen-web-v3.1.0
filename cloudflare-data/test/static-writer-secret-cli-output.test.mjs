import assert from "node:assert/strict";
import { test } from "node:test";
import { writerSecretCliOutput } from "../static-writer-secret-cli.mjs";

const result = {
  status: "synthetic",
  revision: 8,
  active: { versionId: "test-version", deploymentId: "test-deployment", internal: "ignored" },
  "catalog-digest": "test-digest",
  "file-count": 0,
  internal: "ignored",
};
const common = {
  status: "synthetic",
  revision: 8,
  active: { versionId: "test-version", deploymentId: "test-deployment" },
  "catalog-digest": "test-digest",
};

test("計画は従来どおり計画自体を出力する", () => {
  assert.equal(writerSecretCliOutput("plan", result), result);
});

test("適用・記録・照合では既知の項目だけを出力する", () => {
  for (const action of ["apply", "receipt", "reconcile"]) {
    assert.deepEqual(writerSecretCliOutput(action, result), common, action);
  }
});

test("検証だけはファイル数を追加し、0も残す", () => {
  assert.deepEqual(writerSecretCliOutput("verify", result), { ...common, "file-count": 0 });
});
