import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { transitionPublication } from "../publication/static-publication-coordinator.mjs";
import { prepareStaticCatalog } from "../storage/static-data-catalog.mjs";
import { sealAdminAsset } from "../admin/static-admin-crypto.mjs";
import { inspectOfficialBootstrap, registerOfficialBootstrap } from "../operations/official-bootstrap.mjs";
import { OFFICIAL_BOOTSTRAP_CONFIRMATION, officialBootstrapMessage } from "../operations/official-bootstrap-signature.mjs";
import { applyOfficialRegistration, inspectOfficialDeployment, verifyOfficialRegistration, diagnoseOfficialDeployment } from "../official-bootstrap-cli.mjs";

const active = { versionId: "00000000-0000-4000-8000-000000000001", deploymentId: "00000000-0000-4000-8000-000000000002" };
const admin = { uid: "super", role: "super-admin" };
const key = Buffer.alloc(32, 5).toString("base64");
const adminKeys = { "active-key-id": "admin", keys: { admin: Buffer.alloc(32, 6).toString("base64") } };

async function setup() {
  const changes = {};
  for (const path of ["/data/players.json", "/data/battle-analysis/index.json", "/data/rating-state.json",
    "/data/statistics.json", "/data/parts.json", "/data/notices.json"]) changes[path] = "{}";
  changes["/data/tournaments/index.json"] = JSON.stringify({ "publish-revision": 1, tournaments: [] });
  for (const path of ["/data/admin/players.json", "/data/admin/rating-history.json", "/data/admin/publication-state.json"]) {
    changes[path] = await sealAdminAsset(path, {}, adminKeys);
  }
  const prepared = await prepareStaticCatalog(undefined, undefined, 1, changes);
  const files = new Map();
  for (const [path, entry] of Object.entries(prepared.manifest)) {
    files.set(path, Buffer.from(await prepared.get(entry.hash), "base64").toString("utf8"));
  }
  let state;
  const namespace = { idFromName: name => name, get: () => ({ async fetch(_url, options) {
    const { action, input } = JSON.parse(options.body);
    try { state = transitionPublication(state, action, input); return Response.json(state); }
    catch (error) { return Response.json({ error: error.message }, { status: error.status ?? 503 }); }
  } }) };
  const env = { STATIC_MIGRATION_FREEZE: "true", STATIC_BOOTSTRAP_CATALOG_DIGEST: prepared["catalog-digest"],
    STATIC_CODE_UPDATE_KEY: key, PUBLICATION_COORDINATOR: namespace,
    STATIC_ASSETS: { fetch: request => new Response(files.get(new URL(request.url).pathname) ?? null) } };
  const operations = { active: async () => active };
  const input = { "expected-active": active, "catalog-digest": prepared["catalog-digest"], confirmation: OFFICIAL_BOOTSTRAP_CONFIRMATION };
  input.signature = createHmac("sha256", Buffer.from(key, "base64")).update(officialBootstrapMessage(input)).digest("hex");
  return { env, operations, input, files, readState: () => state, report: { status: "prepared", revision: 1,
    "catalog-digest": prepared["catalog-digest"], "file-count": Object.keys(prepared.manifest).length } };
}

test("署名済み初回版だけを登録し、全JSONと管理鍵を照合する", async () => {
  const { env, operations, input, readState, report } = await setup();
  const checked = await inspectOfficialBootstrap(env, admin, adminKeys, operations);
  assert.equal(checked["file-count"], report["file-count"]);
  assert.equal(readState(), null);
  await assert.rejects(() => registerOfficialBootstrap(env, admin, { ...input, signature: "a".repeat(64) }, adminKeys, operations), { status: 403 });
  await assert.rejects(() => registerOfficialBootstrap(env, { uid: "other", role: "admin" }, input, adminKeys, operations), { status: 403 });
  const receipt = await registerOfficialBootstrap(env, admin, input, adminKeys, operations);
  assert.deepEqual(receipt, { status: "registered", revision: 1, active, "catalog-digest": report["catalog-digest"], "file-count": report["file-count"] });
  await assert.rejects(() => registerOfficialBootstrap(env, admin, input, adminKeys, operations), { status: 409 });
  assert.equal(readState().revision, 1);
});

test("不一致・破損・誤った管理鍵を登録せず、凍結設定が必要", async () => {
  const { env, operations, input, files, readState } = await setup();
  await assert.rejects(() => registerOfficialBootstrap(env, admin, input, { ...adminKeys, keys: { admin: key } }, operations));
  const wrongDigest = { ...env, STATIC_BOOTSTRAP_CATALOG_DIGEST: "b".repeat(64) };
  await assert.rejects(() => registerOfficialBootstrap(wrongDigest, admin, input, adminKeys, operations), { status: 409 });
  await assert.rejects(() => inspectOfficialBootstrap({ ...env, STATIC_MIGRATION_FREEZE: "" }, admin, adminKeys, operations), { status: 409 });
  files.set("/data/players.json", '{"changed":true}');
  await assert.rejects(() => registerOfficialBootstrap(env, admin, input, adminKeys, operations), /内容が一致/);
  assert.equal(readState(), null);
});

test("ローカル計画と実配信を再照合して署名し、確認失敗時は再送しない", async () => {
  const { env, operations, report } = await setup();
  let posts = 0;
  const fetcher = async (url, options) => {
    assert.equal(new URL(url).origin, "https://beyrate-data-preview.ogatetsushop.workers.dev");
    if (options.method === "GET") return Response.json(await inspectOfficialBootstrap(env, admin, adminKeys, operations));
    posts++;
    return Response.json(await registerOfficialBootstrap(env, admin, JSON.parse(options.body), adminKeys, operations));
  };
  const plan = await inspectOfficialDeployment("token", report, fetcher);
  await assert.rejects(() => applyOfficialRegistration("token", report, { ...plan, "file-count": 99 }, key, OFFICIAL_BOOTSTRAP_CONFIRMATION, fetcher), /計画/);
  assert.equal(posts, 0);
  const result = await applyOfficialRegistration("token", report, plan, key, OFFICIAL_BOOTSTRAP_CONFIRMATION, fetcher);
  assert.equal(result.status, "registered");
  assert.equal(posts, 1);
  const checked = { status: "verified", revision: 1, "catalog-digest": report["catalog-digest"], "file-count": report["file-count"] };
  assert.deepEqual(await verifyOfficialRegistration("token", report, async () => Response.json(checked)), checked);
});

// 実サービスへ接続せず、診断の段階表示と機密情報の非出力を確認します。
test("初回診断はFirebase認証成功後のGET失敗だけを安全に報告する", async () => {
  const { report } = await setup();
  const credentials = async () => ({ "login-id": "sample", password: "secret-password" });
  let calls = 0;
  const fetcher = async (_url, options) => {
    calls++;
    if (calls === 1) {
      assert.equal(options.method, "POST");
      return Response.json({ idToken: "secret-token" });
    }
    assert.equal(options.method, "GET");
    return Response.json({ error: "secret-token secret-password" }, { status: 503 });
  };
  assert.deepEqual(await diagnoseOfficialDeployment(report, credentials, "api-key", fetcher), {
    status: "failed", stage: "worker-bootstrap", reason: "詳細非公開のエラーです。",
    "firebase-sign-in": "ok", "worker-http-status": 503,
  });
  assert.equal(calls, 2);
  const failed = await diagnoseOfficialDeployment(report, credentials, "api-key", async () => new Response(null, { status: 400 }));
  assert.deepEqual(failed, { status: "failed", stage: "firebase-sign-in", reason: "管理者ログインに失敗しました (HTTP 400)。" });
});

test("初回診断は既知の実行制限コードを本文なしで表示する", async () => {
  const { report } = await setup();
  const result = await diagnoseOfficialDeployment(report, async () => ({ "login-id": "sample", password: "pass" }), "api-key",
    async (_url, options) => options.method === "POST" ? Response.json({ idToken: "token" }) : new Response("Error 1102 secret", { status: 500 }));
  assert.equal(result["worker-runtime-code"], "1102");
  assert.equal(result.reason, "JSON以外のエラー応答です。");
});
