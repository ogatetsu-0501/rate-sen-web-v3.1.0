import test from "node:test";
import assert from "node:assert/strict";
import { OPERATION_PATHS as paths } from "../operations/operation-paths.mjs";
import { handleOperationsRoutes } from "../routes/operations-routes.mjs";
import { respondWorkerError } from "../routes/worker-http.mjs";
import { prepareStaticCatalog } from "../storage/static-data-catalog.mjs";

const uuid = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const admin = { uid: "qa-admin", role: "super-admin" };
const active = { deploymentId: uuid(1), versionId: uuid(2) };
const token = uuid(3);

async function fixture(t) {
  const catalog = await prepareStaticCatalog(null, null, 7, {});
  const receipt = { owner: admin.uid, token, revision: 7, active,
    "catalog-digest": catalog["catalog-digest"], "source-digest": "d".repeat(64) };
  const calls = [];
  const fetchCloudflare = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(new URL(url).hostname, "api.cloudflare.com");
    assert.equal(options.method, "GET");
    calls.push("active");
    return Response.json({ success: true, result: { deployments: [
      { id: active.deploymentId, versions: [{ version_id: active.versionId, percentage: 100 }] },
    ] } });
  });
  const env = {
    CF_ACCOUNT_ID: "a".repeat(32), CF_API_TOKEN: "synthetic",
    STATIC_MIGRATION_FREEZE: "true",
    PUBLICATION_COORDINATOR: {
      idFromName: name => name,
      get: () => ({ async fetch(_url, options) {
        const { action } = JSON.parse(options.body);
        assert.equal(action, "status"); // 正常な照合は既存確定記録を読むだけ
        calls.push(action);
        return Response.json({ revision: 7, active, reservation: null, "catalog-digest": receipt["catalog-digest"],
          "last-code-receipt": receipt, "last-official-sync-receipt": receipt });
      } }),
    },
    STATIC_ASSETS: { async fetch(request) {
      const path = new URL(request.url).pathname;
      assert(Object.hasOwn(catalog.manifest, path));
      calls.push(path);
      return new Response(Buffer.from(await catalog.get(catalog.manifest[path].hash), "base64"));
    } },
  };
  return { env, receipt, calls, fetchCloudflare };
}

async function submit(path, input, env, actor = admin) {
  const url = new URL(path, "https://synthetic.invalid");
  const request = new Request(url, { method: "POST", body: input });
  const response = await handleOperationsRoutes(request, env, url, actor, "synthetic")
    .catch(error => respondWorkerError(request, env, error));
  return [response.status, await response.json()];
}

test("運用の通常JSONで静的照合と確定済み記録の再照合を行い、既存の処理順を維持する", async t => {
  const { env, receipt, calls } = await fixture(t);
  const sourceDigest = receipt["source-digest"];
  const result = { revision: receipt.revision, active, "catalog-digest": receipt["catalog-digest"] };
  assert.deepEqual(await submit(paths.verify, ' { "expected-revision": 7 } ', env),
    [200, { status: "verified", revision: 7, "file-count": 2, "catalog-digest": receipt["catalog-digest"] }]);
  assert.deepEqual(calls.splice(0), ["status", "active", "/data/catalog.json", "/data/health.json", "status", "active"]);
  assert.deepEqual(await submit(paths.codeUpdateReconcile, JSON.stringify({ token }), env),
    [200, { status: "published", ...result }]);
  assert.deepEqual(calls.splice(0), ["status", "status"]);
  assert.deepEqual(await submit(paths.officialResyncReconcile, JSON.stringify({ token }), env),
    [200, { status: "published", ...result, "source-digest": sourceDigest }]);
  assert.deepEqual(calls, ["status"]);
});

test("版の未入力、照合トークンの未入力と権限不足で各運用処理の既存応答を維持する", async t => {
  const { env, calls, fetchCloudflare } = await fixture(t);
  assert.equal((await submit(paths.verify, "{}", env))[0], 400);
  assert.equal((await submit(paths.codeUpdateReconcile, "{}", env))[0], 400);
  assert.equal((await submit(paths.officialResyncReconcile, "{}", env))[0], 409);
  assert.deepEqual(calls.splice(0), ["status"]);
  for (const path of [paths.verify, paths.codeUpdateReconcile, paths.officialResyncReconcile]) {
    assert.equal((await submit(path, JSON.stringify({ "expected-revision": 7, token }), env, { ...admin, role: "admin" }))[0], 403);
    assert.deepEqual(await submit(path, "{", env), [400, { error: "JSONの形式が不正です。" }]);
  }
  assert.deepEqual(calls, []);
  assert.equal(fetchCloudflare.mock.callCount(), 0);
});
