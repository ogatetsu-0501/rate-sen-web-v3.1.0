import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { prepareStaticCatalog } from "../storage/static-data-catalog.mjs";
import { transitionPublication } from "../publication/static-publication-coordinator.mjs";
import { publishStaticWriterSecrets } from "../operations/static-writer-secret-publication.mjs";
import { writerSecretUpdateMessage } from "../operations/static-writer-secret-signature.mjs";
import { planWriterSecretUpdate, applyWriterSecretUpdate } from "../static-writer-secret-cli.mjs";

const active = { versionId: "00000000-0000-4000-8000-000000000001", deploymentId: "00000000-0000-4000-8000-000000000002" };
const next = { versionId: "00000000-0000-4000-8000-000000000003", deploymentId: "00000000-0000-4000-8000-000000000004" };
const uid = "auth-writer-" + "a".repeat(32);
const credentials = { version: 1, projectId: "beyrate-prod", uid, email: uid + "@beyrate-worker.invalid",
  password: "b".repeat(43), apiKey: "c".repeat(30) };
const key = Buffer.alloc(32, 8).toString("base64");
const admin = { uid: "super", role: "super-admin" };
const sign = input => createHmac("sha256", Buffer.from(key, "base64")).update(writerSecretUpdateMessage(input)).digest("hex");

async function setup() {
  const prepared = await prepareStaticCatalog(undefined, undefined, 7, { "/data/players.json": '{"players":[]}' });
  let state = transitionPublication(undefined, "initialize", { revision: 7, active, "catalog-digest": prepared["catalog-digest"] });
  let deployed = active;
  const calls = [];
  const namespace = { idFromName: name => name, get: () => ({ async fetch(_url, options) {
    const { action, input } = JSON.parse(options.body);
    try { state = transitionPublication(state, action, input); return Response.json(state); }
    catch (error) { return Response.json({ error: error.message }, { status: error.status }); }
  } }) };
  const env = { STATIC_MIGRATION_FREEZE: "true", FIREBASE_PROJECT_ID: "beyrate-prod", STATIC_CODE_UPDATE_KEY: key,
    PUBLICATION_COORDINATOR: namespace, STATIC_ASSETS: { async fetch(request) {
      const entry = prepared.manifest[new URL(request.url).pathname];
      return new Response(Buffer.from(await prepared.get(entry.hash), "base64").toString("utf8"));
    } } };
  const base = { "expected-revision": 7, "expected-active": active, "catalog-digest": prepared["catalog-digest"] };
  const input = { ...base, "update-token": "00000000-0000-4000-8000-000000000005", credentials };
  input.signature = sign(input);
  const operations = {
    async verifyWriter(value) { assert.deepEqual(value, credentials); calls.push("verify"); },
    async active() { return deployed; },
    async create(_config, assets, revision, value) {
      calls.push("create");
      assert.deepEqual(value, credentials);
      assert.equal(revision, 7);
      assert.deepEqual(assets.manifest, prepared.manifest);
      return { versionId: next.versionId, previousVersionId: active.versionId, previousDeploymentId: active.deploymentId };
    },
    async activate(_config, _prepared, _fetcher, beforeSwitch) {
      calls.push("activate"); await beforeSwitch(); deployed = next;
    },
  };
  return { env, base, input, operations, calls, current: () => state };
}

test("署名付きSecret設定はデータ番号を維持し、DOへ資格情報を保存しない", async () => {
  const { env, input, operations, calls, current } = await setup();
  const result = await publishStaticWriterSecrets(env, admin, input, operations);
  assert.deepEqual(calls, ["verify", "create", "activate"]);
  assert.equal(result.revision, 7);
  assert.deepEqual(result.active, next);
  assert.equal(result["catalog-digest"], input["catalog-digest"]);
  assert.ok(!JSON.stringify(current()).includes(credentials.password));
  assert.ok(!JSON.stringify(result).includes(credentials.password));
  assert.equal(current().reservation, null);
});

test("署名改変、通常管理者、設定済み、認証失敗、古い基準版を拒否する", async () => {
  const { env, input, operations, calls, current } = await setup();
  await assert.rejects(() => publishStaticWriterSecrets(env, { uid: "normal", role: "admin" }, input, operations));
  await assert.rejects(() => publishStaticWriterSecrets(env, admin, { ...input, credentials: { ...credentials, password: "d".repeat(43) } }, operations));
  await assert.rejects(() => publishStaticWriterSecrets({ ...env, PLAYER_AUTH_WRITER_UID: uid }, admin, input, operations));
  await assert.rejects(() => publishStaticWriterSecrets({ ...env, STATIC_PLAYER_AUTH_ENABLED: "true" }, admin, input, operations));
  await assert.rejects(() => publishStaticWriterSecrets(env, admin, input, { ...operations, async verifyWriter() { throw Error("invalid"); } }));
  const stale = { ...input, "expected-revision": 6 }; stale.signature = sign(stale);
  await assert.rejects(() => publishStaticWriterSecrets(env, admin, stale, operations));
  assert.ok(!calls.includes("create"));
  assert.equal(current().reservation, null);
});

test("CLIは資格情報を計画に保存せず、改変時に送信しない", async () => {
  const { base } = await setup();
  const calls = [];
  const fetcher = async (url, options) => {
    assert.equal(options.redirect, "error");
    calls.push(options.method);
    if (url.endsWith("/base")) return Response.json(base);
    const input = JSON.parse(options.body);
    assert.equal(input.signature, sign(input));
    assert.deepEqual(input.credentials, credentials);
    return Response.json({ status: "published", revision: 7, active: next, "catalog-digest": base["catalog-digest"] });
  };
  const plan = await planWriterSecretUpdate("token", credentials, fetcher);
  assert.ok(!JSON.stringify(plan).includes(credentials.password));
  assert.ok(!JSON.stringify(plan).includes(credentials.email));
  await assert.rejects(() => applyWriterSecretUpdate("token", { ...credentials, password: "d".repeat(43) }, plan, key, "INSTALL_VERIFIED_PLAYER_AUTH_SECRETS", fetcher));
  assert.deepEqual(calls, ["GET"]);
  await applyWriterSecretUpdate("token", credentials, plan, key, "INSTALL_VERIFIED_PLAYER_AUTH_SECRETS", fetcher);
  assert.deepEqual(calls, ["GET", "GET", "POST"]);
});
