import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, createHash } from "node:crypto";
import { prepareStaticCatalog } from "../storage/static-data-catalog.mjs";
import { transitionPublication } from "../publication/static-publication-coordinator.mjs";
import { inspectR2Retirement, retireStaticR2 } from "../operations/static-r2-retirement.mjs";
import { r2RetirementMessage } from "../operations/static-r2-retirement-signature.mjs";
import { codeUpdateMessage } from "../operations/static-code-signature.mjs";
import { planR2Retirement, applyR2Retirement, verifyR2Retirement } from "../static-r2-retirement-cli.mjs";

const active = { versionId: "00000000-0000-4000-8000-000000000001", deploymentId: "00000000-0000-4000-8000-000000000002" };
const next = { versionId: "00000000-0000-4000-8000-000000000003", deploymentId: "00000000-0000-4000-8000-000000000004" };
const admin = { uid: "super", role: "super-admin" };
const key = Buffer.alloc(32, 12).toString("base64");
const bundle = Buffer.from("export default {}");
const sign = (input, message = r2RetirementMessage) => createHmac("sha256", Buffer.from(key, "base64")).update(message(input)).digest("hex");
const confirm = "RETIRE_VERIFIED_R2_BINDINGS";

async function setup() {
  const prepared = await prepareStaticCatalog(undefined, undefined, 7, { "/data/players.json": '{"players":[]}' });
  let state = transitionPublication(undefined, "initialize", { revision: 7, active, "catalog-digest": prepared["catalog-digest"] });
  let deployed = active;
  const calls = [];
  const base = { "expected-revision": 7, "expected-active": active, "catalog-digest": prepared["catalog-digest"] };
  const auth = { ...base, "worker-enabled": true, mode: { phase: "active" } };
  const version = { main_module: "entry.js", modules: [{ name: "entry.js", content_base64: bundle.toString("base64") }],
    bindings: ["BATTLE_ANALYSIS_R2", "TOURNAMENT_R2"].map(name => ({ name, type: "r2_bucket" })) };
  const namespace = { idFromName: name => name, get: () => ({ async fetch(_url, options) {
    const { action, input } = JSON.parse(options.body);
    try {
      state = transitionPublication(state, action, input);
      return Response.json(state);
    } catch (error) { return Response.json({ error: error.message }, { status: error.status }); }
  } }) };
  const env = { STATIC_MIGRATION_FREEZE: "true", STATIC_PLAYER_AUTH_ENABLED: "true", STATIC_CODE_UPDATE_KEY: key,
    PUBLICATION_COORDINATOR: namespace, STATIC_ASSETS: { async fetch(request) {
      const entry = prepared.manifest[new URL(request.url).pathname];
      return new Response(Buffer.from(await prepared.get(entry.hash), "base64").toString("utf8"));
    } } };
  const operations = {
    async inspectAuth() { calls.push("auth"); return auth; },
    async readVersion() { return { active: deployed, version }; },
    async active() { return deployed; },
    async verifyAssets() { calls.push("verify"); return { status: "verified", "catalog-digest": base["catalog-digest"] }; },
    async checkWriter() { calls.push("writer"); },
    async create(_config, assets, revision, code) {
      calls.push("create");
      assert.deepEqual(assets.manifest, prepared.manifest);
      assert.equal(revision, 7);
      assert.equal(code, bundle.toString("base64"));
      return { versionId: next.versionId, previousVersionId: active.versionId, previousDeploymentId: active.deploymentId };
    },
    async activate(_config, _candidate, _fetcher, beforeSwitch) {
      await beforeSwitch();
      calls.push("activate");
      deployed = next;
    },
  };
  const input = { ...base, "update-token": "00000000-0000-4000-8000-000000000005", code: bundle.toString("base64") };
  input.signature = sign(input);
  return { env, auth, version, input, base, operations, calls, current: () => state };
}

test("R2切離しは認証稼働と全JSONを検証し、同じ公開リビジョンで確定する", async () => {
  const { env, input, operations, calls, current } = await setup();
  const result = await retireStaticR2(env, admin, input, operations);
  assert.deepEqual(calls, ["auth", "verify", "create", "writer", "activate"]);
  assert.deepEqual(result.active, next);
  assert.equal(result.revision, 7);
  assert.equal(result["catalog-digest"], input["catalog-digest"]);
  assert.equal(current().reservation, null);
});

test("通常コード署名・未移行・不明なR2接続・全件照合失敗では候補を生成しない", async () => {
  const { env, auth, version, input, operations, calls } = await setup();
  await assert.rejects(() => retireStaticR2(env, { uid: "normal", role: "admin" }, input, operations));
  await assert.rejects(() => retireStaticR2(env, admin, { ...input, signature: sign(input, codeUpdateMessage) }, operations));
  auth.mode.phase = "migration-pending";
  await assert.rejects(() => retireStaticR2(env, admin, input, operations));
  auth.mode.phase = "active";
  version.bindings.push({ name: "UNKNOWN_R2", type: "r2_bucket" });
  await assert.rejects(() => retireStaticR2(env, admin, input, operations));
  version.bindings.pop();
  await assert.rejects(() => retireStaticR2(env, admin, input, { ...operations, async verifyAssets() { return { status: "failed" }; } }));
  assert.ok(!calls.includes("create"));
});

test("配信直前に専用認証が失効したら確定しない", async () => {
  const { env, input, operations, calls, current } = await setup();
  operations.checkWriter = async () => { throw new Error("失効"); };
  await assert.rejects(() => retireStaticR2(env, admin, input, operations));
  assert.ok(!calls.includes("activate"));
  assert.equal(current().reservation, null);
  assert.deepEqual(current().active, active);
});

test("CLIはコード・基準版・署名用途を固定し、配信後は実コードとR2接続なしを照合する", async () => {
  const { base } = await setup();
  const digest = createHash("sha256").update(bundle).digest("hex");
  const receipt = { status: "published", revision: 7, active: next, "catalog-digest": base["catalog-digest"] };
  let published = false;
  let postCount = 0;
  let actualDigest = digest;
  let keepR2 = false;
  const fetcher = async (url, options) => {
    const path = new URL(url).pathname;
    const current = { ...base, "expected-active": published ? next : active };
    if (path.endsWith("/r2-retirement") && options.method === "GET") return Response.json({ status: "verified", ...current,
      "r2-bindings": published && !keepR2 ? [] : ["BATTLE_ANALYSIS_R2", "TOURNAMENT_R2"], "code-digest": actualDigest });
    if (path.endsWith("/base")) return Response.json(current);
    if (path.endsWith("/r2-retirement") && options.method === "POST") {
      postCount += 1;
      const input = JSON.parse(options.body);
      assert.equal(input.signature, sign(input));
      published = true;
      return Response.json(receipt);
    }
    if (path.endsWith("/receipt")) return Response.json(receipt);
    if (path.endsWith("/static-migration/verify")) return Response.json({ status: "verified", revision: 7,
      "catalog-digest": base["catalog-digest"], "file-count": 3 });
    assert.fail("Unexpected request");
  };
  const plan = await planR2Retirement("token", bundle, fetcher);
  assert.equal(plan.kind, "r2-retirement");
  await assert.rejects(() => applyR2Retirement("token", bundle, plan, key, "wrong", fetcher));
  await assert.rejects(() => applyR2Retirement("token", Buffer.from("changed"), plan, key, confirm, fetcher));
  assert.equal(postCount, 0);
  await applyR2Retirement("token", bundle, plan, key, confirm, fetcher);
  assert.equal(postCount, 1);
  const checked = await verifyR2Retirement("token", plan, fetcher);
  assert.deepEqual(checked["r2-bindings"], []);
  actualDigest = "b".repeat(64);
  await assert.rejects(() => verifyR2Retirement("token", plan, fetcher));
  actualDigest = digest;
  keepR2 = true;
  await assert.rejects(() => verifyR2Retirement("token", plan, fetcher));
});
