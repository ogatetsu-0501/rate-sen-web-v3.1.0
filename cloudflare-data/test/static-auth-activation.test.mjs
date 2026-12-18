import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { prepareStaticCatalog } from "../storage/static-data-catalog.mjs";
import { transitionPublication } from "../publication/static-publication-coordinator.mjs";
import { inspectStaticAuthActivation, enableStaticAuth } from "../operations/static-auth-activation.mjs";
import { authActivationMessage } from "../operations/static-auth-activation-signature.mjs";
import { planAuthActivation, applyAuthActivation, assertLivePendingAuth } from "../static-auth-activation-cli.mjs";

const active = { versionId: "00000000-0000-4000-8000-000000000001", deploymentId: "00000000-0000-4000-8000-000000000002" };
const next = { versionId: "00000000-0000-4000-8000-000000000003", deploymentId: "00000000-0000-4000-8000-000000000004" };
const admin = { uid: "super", role: "super-admin" };
const key = Buffer.alloc(32, 9).toString("base64");
const sign = input => createHmac("sha256", Buffer.from(key, "base64")).update(authActivationMessage(input)).digest("hex");
const confirm = "ENABLE_VERIFIED_PLAYER_AUTH";

async function setup() {
  const prepared = await prepareStaticCatalog(undefined, undefined, 7, { "/data/players.json": '{"players":[]}' });
  let state = transitionPublication(undefined, "initialize", { revision: 7, active, "catalog-digest": prepared["catalog-digest"] });
  let deployed = active;
  const calls = [];
  const mode = { phase: "migration-pending", "writer-uid": "writer", revision: 7, "catalog-digest": prepared["catalog-digest"],
    "source-digest": "a".repeat(64), "target-digest": "b".repeat(64) };
  const namespace = { idFromName: name => name, get: () => ({ async fetch(_url, options) {
    const { action, input } = JSON.parse(options.body);
    try {
      state = transitionPublication(state, action, input);
      return Response.json(state);
    } catch (error) { return Response.json({ error: error.message }, { status: error.status }); }
  } }) };
  const env = { STATIC_MIGRATION_FREEZE: "true", FIREBASE_PROJECT_ID: "beyrate-prod", STATIC_CODE_UPDATE_KEY: key,
    PUBLICATION_COORDINATOR: namespace, STATIC_ASSETS: { async fetch(request) {
      const entry = prepared.manifest[new URL(request.url).pathname];
      return new Response(Buffer.from(await prepared.get(entry.hash), "base64").toString("utf8"));
    } } };
  const name = "projects/beyrate-prod/databases/(default)/documents/system-config/player-auth-registry";
  const operations = {
    async active() { return deployed; },
    async readMode() {
      calls.push("mode");
      return { uid: mode["writer-uid"], token: "private-token", fields: Object.fromEntries(
        Object.entries(mode).map(([field, value]) => [field, field === "revision" ? { integerValue: String(value) } : { stringValue: value }])) };
    },
    async fetcher(url, options) {
      // Workersのグローバルfetchと同様に、operationsをthisにした呼び出しを拒否します。
      assert.equal(this, undefined);
      assert.equal(url, "https://firestore.googleapis.com/v1/" + name);
      assert.equal(options.headers.authorization, "Bearer private-token");
      calls.push("registry");
      return mode.phase === "migration-pending" ? new Response(null, { status: 403 })
        : Response.json({ name, fields: { "player-ids": { arrayValue: {} } } });
    },
    async create(_config, assets, revision) {
      calls.push("create");
      assert.deepEqual(assets.manifest, prepared.manifest);
      assert.equal(revision, 7);
      return { versionId: next.versionId, previousVersionId: active.versionId, previousDeploymentId: active.deploymentId };
    },
    async activate(_config, _prepared, _fetcher, beforeSwitch) {
      await beforeSwitch();
      calls.push("activate");
      deployed = next;
    },
  };
  const input = { "expected-revision": 7, "expected-active": active, "catalog-digest": mode["catalog-digest"],
    "update-token": "00000000-0000-4000-8000-000000000005",
    "writer-uid": mode["writer-uid"], "source-digest": mode["source-digest"], "target-digest": mode["target-digest"] };
  input.signature = sign(input);
  return { env, mode, input, operations, calls, current: () => state };
}

test("実配信中のSecretとpendingの読み取り制限を照合してから固定フラグを配信する", async () => {
  const { env, mode, input, operations, calls, current } = await setup();
  const checked = await inspectStaticAuthActivation(env, admin, operations);
  assert.deepEqual(checked.mode, mode);
  assert.equal(checked["worker-enabled"], false);
  assert.ok(!JSON.stringify(checked).includes("private-token"));
  const result = await enableStaticAuth(env, admin, input, operations);
  assert.equal(result.revision, 7);
  assert.deepEqual(result.active, next);
  assert.equal(result["catalog-digest"], mode["catalog-digest"]);
  assert.equal(mode.phase, "migration-pending");
  assert.equal(current().reservation, null);
  assert.equal(calls.filter(call => call === "activate").length, 1);
  assert.ok(!JSON.stringify(current()).includes("private-token"));
});

test("署名・権限・照合値・pendingの読み取り制限が不正なら配信しない", async () => {
  const { env, input, operations, calls, current } = await setup();
  await assert.rejects(() => enableStaticAuth(env, { uid: "normal", role: "admin" }, input, operations));
  await assert.rejects(() => enableStaticAuth(env, admin, { ...input, "source-digest": "c".repeat(64) }, operations));
  const stale = { ...input, "target-digest": "c".repeat(64) };
  stale.signature = sign(stale);
  await assert.rejects(() => enableStaticAuth(env, admin, stale, operations));
  await assert.rejects(() => enableStaticAuth(env, admin, input, { ...operations, async fetcher() { return Response.json({}); } }));
  await assert.rejects(() => enableStaticAuth({ ...env, STATIC_PLAYER_AUTH_ENABLED: "true" }, admin, input, operations));
  assert.ok(!calls.includes("create"));
  assert.equal(current().reservation, null);
});

test("配信直前に移行状態が変わった場合は切替せず予約を解除する", async () => {
  const { env, mode, input, operations, calls, current } = await setup();
  const create = operations.create;
  operations.create = async (...args) => {
    const result = await create(...args);
    mode.phase = "active";
    return result;
  };
  await assert.rejects(() => enableStaticAuth(env, admin, input, operations));
  assert.ok(!calls.includes("activate"));
  assert.equal(current().reservation, null);
});

test("active時は一覧の読み取り成功を要求し、移行時とは異なる現在の公開番号も許可する", async () => {
  const { env, mode, operations } = await setup();
  mode.phase = "active";
  mode.revision = 6;
  mode["catalog-digest"] = "c".repeat(64);
  const checked = await inspectStaticAuthActivation({ ...env, STATIC_PLAYER_AUTH_ENABLED: "true" }, admin, operations);
  assert.equal(checked["expected-revision"], 7);
  assert.equal(checked.mode.revision, 6);
  assert.equal(checked["worker-enabled"], true);
  await assert.rejects(() => inspectStaticAuthActivation(env, admin, { ...operations, async fetcher() { return new Response(null, { status: 403 }); } }));
});

test("CLIはlive pending照合を要求し、基準変更・誤った確認文字列では送信しない", async () => {
  const { mode, input } = await setup();
  const calls = [];
  let enabled = false;
  const fetcher = async (url, options) => {
    calls.push(options.method);
    if (options.method === "GET") return Response.json({ status: "verified", "expected-revision": 7,
      "expected-active": enabled ? next : active, "catalog-digest": mode["catalog-digest"], mode, "worker-enabled": enabled });
    const body = JSON.parse(options.body);
    assert.equal(body.signature, sign(body));
    assert.equal(body["writer-uid"], input["writer-uid"]);
    enabled = true;
    return Response.json({ status: "published", revision: 7, active: next, "catalog-digest": mode["catalog-digest"] });
  };
  const plan = await planAuthActivation("admin-token", fetcher);
  await assert.rejects(() => assertLivePendingAuth("admin-token", mode, fetcher));
  await assert.rejects(() => applyAuthActivation("admin-token", plan, key, "wrong", fetcher));
  await assert.rejects(() => applyAuthActivation("admin-token", { ...plan, "source-digest": "d".repeat(64) }, key, confirm, fetcher));
  assert.ok(!calls.includes("POST"));
  await applyAuthActivation("admin-token", plan, key, confirm, fetcher);
  await assertLivePendingAuth("admin-token", mode, fetcher);
  await assert.rejects(() => assertLivePendingAuth("admin-token", { ...mode, "writer-uid": "other" }, fetcher));
  assert.equal(calls.filter(method => method === "POST").length, 1);
});
