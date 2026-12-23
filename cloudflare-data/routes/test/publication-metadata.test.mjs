import assert from "node:assert/strict";
import { test } from "node:test";
import { STATIC_PUBLICATION_PATHS as PATHS } from "../../../packages/shared/src/static-publication-paths.mjs";
import { handleAdminRoutes } from "../admin-routes.mjs";
import { respondWorkerError } from "../worker-http.mjs";

const token = "00000000-0000-4000-8000-000000000101";
const revision = Number.MAX_SAFE_INTEGER;
const player = { "expected-revision": revision, "draft-token": token, "player-id": "A".repeat(128) };
const admin = { uid: "fixture", role: "admin" };

async function post(path, body, env) {
  const url = new URL(path, "https://workspace.example.test");
  const request = new Request(url, { method: "POST", body });
  return handleAdminRoutes(request, env, url, admin, "fixture")
    .catch(error => respondWorkerError(request, env, error));
}

test("公開予約の解除は通常のUUIDと4 KiB境界で同じ処理を1回ずつ行う", async () => {
  const calls = [];
  const env = { PUBLICATION_COORDINATOR: {
    idFromName: name => name,
    get: () => ({ fetch: async (_url, options) => {
      calls.push(JSON.parse(options.body));
      return Response.json({});
    } }),
  } };
  const source = JSON.stringify({ token });
  for (const body of [source, source.padEnd(4096)]) {
    const response = await post(PATHS.release, body, env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "released" });
  }
  assert.deepEqual(calls, Array(2).fill({ action: "release-reserved", input: { owner: admin.uid, token } }));
});

test("公開メタデータ5操作の通常JSONは234 B以内で、4 KiB超は共通の413を返す", async () => {
  for (const [path, payload] of [
    [PATHS.reserve, { "expected-revision": revision, token }],
    [PATHS.release, { token }],
    [PATHS.playerAdd, player],
    [PATHS.playerDisplay, player],
    [PATHS.playerDelete, player],
  ]) {
    const source = JSON.stringify(payload);
    assert.ok(new TextEncoder().encode(source).byteLength <= 234);
    const response = await post(path, source.padEnd(4097), {});
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: "公開手続きの入力が大きすぎます。" });
  }
});
