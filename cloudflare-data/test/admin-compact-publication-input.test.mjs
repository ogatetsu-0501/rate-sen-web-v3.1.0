import assert from "node:assert/strict";
import test from "node:test";
import { STATIC_PUBLICATION_PATHS as paths } from "../../packages/shared/src/static-publication-paths.mjs";
import { handleAdminRoutes } from "../routes/admin-routes.mjs";
import { respondWorkerError } from "../routes/worker-http.mjs";
import { PublicationCoordinator } from "../publication/static-publication-coordinator.mjs";

test("管理画面が送る通常のJSONで公開予約を取り解除する。確定版は変えない", async t => {
  const uuid = value => "00000000-0000-4000-8000-" + String(value).padStart(12, "0");
  const owner = "synthetic-admin";
  const draftToken = uuid(3);
  const active = { deploymentId: uuid(1), versionId: uuid(2) };
  const state = new Map();
  const coordinator = new PublicationCoordinator({ storage: {
    transaction(run) {
      return run({ async get(key) { return structuredClone(state.get(key)); },
        async put(key, value) { state.set(key, structuredClone(value)); } });
    },
  } });
  const requestCoordinator = (action, input = {}) => coordinator.fetch(new Request("https://coordinator.invalid/transition", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, input }),
  }));
  const catalogDigest = "f".repeat(64);
  assert.equal((await requestCoordinator("initialize", { active, revision: 7, "catalog-digest": catalogDigest })).status, 200);
  const steps = [];
  const env = { CF_ACCOUNT_ID: "a".repeat(32), CF_API_TOKEN: "synthetic",
    PUBLICATION_COORDINATOR: { idFromName: name => name, get: () => ({ async fetch(_url, options) {
      const { action, input } = JSON.parse(options.body);
      steps.push(action);
      return requestCoordinator(action, input);
    } }) } };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(new URL(url).hostname, "api.cloudflare.com");
    assert.equal(options.method, "GET");
    steps.push("active");
    return Response.json({ success: true, result: { deployments: [
      { id: active.deploymentId, versions: [{ version_id: active.versionId, percentage: 100 }] },
    ] } });
  });
  const readState = async () => (await requestCoordinator("status")).json();
  const before = await readState();
  async function post(path, json) {
    const url = new URL(path, "https://admin.invalid");
    const request = new Request(url, { method: "POST", body: JSON.stringify(json) });
    const response = await handleAdminRoutes(request, env, url, { uid: owner, role: "admin" }, "synthetic")
      .catch(error => respondWorkerError(request, env, error));
    return { status: response.status, value: await response.json() };
  }

  const reserved = await post(paths.reserve, { "expected-revision": 7, token: draftToken });
  assert.equal(reserved.status, 200);
  assert.equal(reserved.value.token, draftToken);
  assert(Number.isFinite(reserved.value["expires-at"]));
  const during = await readState();
  assert.equal(during.reservation.owner, owner);
  assert.equal(during.reservation.token, draftToken);
  assert.equal(during.revision, before.revision);

  const released = await post(paths.release, { token: draftToken });
  assert.deepEqual(released, { status: 200, value: { status: "released" } });
  const after = await readState();
  assert.equal(after.reservation, null);
  assert.equal(after.revision, before.revision);
  assert.deepEqual(after.active, before.active);
  assert.equal(after["catalog-digest"], before["catalog-digest"]);
  assert.deepEqual(steps, ["status", "active", "reserve", "release-reserved"]);
});
