import assert from "node:assert/strict";
import { test } from "node:test";
import { OPERATION_PATHS } from "../../operations/operation-paths.mjs";
import { handleOperationsRoutes } from "../operations-routes.mjs";
import { respondWorkerError } from "../worker-http.mjs";

const origin = "https://workspace.example.test";
const env = { ALLOWED_ORIGINS: origin };

async function route(path, body, role = "super-admin", options = env) {
  const url = new URL(path, "https://local.example.test");
  const request = new Request(url, { method: "POST", body, headers: { origin } });
  try {
    return await handleOperationsRoutes(request, options, url, { uid: "synthetic", role });
  } catch (error) {
    return respondWorkerError(request, options, error);
  }
}

for (const [path, validationStatus] of [
  [OPERATION_PATHS.writerSecretUpdate, 409],
  [OPERATION_PATHS.r2Retirement, 403],
]) {
  test(`運用POST ${path} のJSON入力エラーと業務結果を区別する`, async () => {
    const malformed = await route(path, "{");
    assert.equal(malformed.status, 400);
    assert.deepEqual(await malformed.json(), { error: "JSONの形式が不正です。" });
    assert.equal(malformed.headers.get("cache-control"), "no-store");
    assert.equal(malformed.headers.get("access-control-allow-origin"), origin);
    assert.equal((await route(path, "{", "admin")).status, 403);
    assert.equal((await route(path, "{}")).status, validationStatus);
  });
}

test("入力を解析した後の想定外の運用失敗は固定の503応答を保つ", async () => {
  // 運用設定を読む瞬間に障害を発生させ、外部サービスへは接続しない。
  const options = { ...env, get STATIC_MIGRATION_FREEZE() { throw new Error("synthetic dependency outage"); } };
  const response = await route(OPERATION_PATHS.writerSecretUpdate, "{}", "super-admin", options);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "認証Secret更新を確認できません。" });
});

for (const path of [OPERATION_PATHS.verify, OPERATION_PATHS.officialResyncReconcile, OPERATION_PATHS.codeUpdateReconcile]) {
  test(`運用照合 ${path} は過大な本文を業務処理の前に拒否する`, async () => {
    const oversized = await route(path, JSON.stringify({ token: "x".repeat(4096) }));
    assert.equal(oversized.status, 413);
    assert.deepEqual(await oversized.json(), { error: "運用照合の入力が大きすぎます。" });
    assert.equal((await route(path, "{")).status, 400);
  });
}
