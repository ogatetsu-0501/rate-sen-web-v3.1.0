import test from "node:test";
import assert from "node:assert/strict";
import { createPreviewAssetVersion, activatePreviewAssetVersion, createStaticCodeVersion, createStaticWriterSecretVersion, createStaticAuthEnableVersion, createStaticCatalogVersion, createStaticR2FreeCodeVersion, inspectLegacyR2Bindings } from "../storage/static-assets-deployment.mjs";

const config = { accountId: "a".repeat(32), apiToken: "mock-token" };
const oldVersion = "00000000-0000-4000-8000-000000000001";
const oldDeployment = "00000000-0000-4000-8000-000000000002";
const newVersion = "00000000-0000-4000-8000-000000000003";
const newDeployment = "00000000-0000-4000-8000-000000000004";
const files = { "/data/players.json": '{"players":[]}' };
const success = result => Response.json({ success: true, result });

// 配信中の版とAPI応答を模擬します。実環境には接続しません。
function createMock() {
  const calls = [];
  const base = {
    id: oldVersion,
    main_module: "worker.mjs",
    modules: [
      { name: "worker.mjs", content_type: "application/javascript+module", content_base64: "ZXhwb3J0IHt9" },
      { name: "_headers", content_type: "text/plain", content_base64: "Y29ycw==" },
    ],
    compatibility_date: "2026-11-20",
    bindings: ["TOURNAMENT_R2", "FIREBASE_PROJECT_ID", "ALLOWED_ORIGINS", "CF_ACCOUNT_ID", "CF_API_TOKEN"].map(name => ({ name })),
    assets: { config: { run_worker_first: ["/api/*"], not_found_handling: "none" } },
  };
  const state = { versionId: oldVersion, deploymentId: oldDeployment, percentage: 100 };
  async function fetcher(url, options) {
    calls.push({ url, options });
    if (url.endsWith("/deployments") && options.method === "GET") {
      return success({ deployments: [{ id: state.deploymentId, versions: [{ version_id: state.versionId, percentage: state.percentage }] }] });
    }
    if (url.includes("/versions/") && options.method === "GET") return success(base);
    if (url.endsWith("/assets-upload-session")) return success({ jwt: "asset-token", buckets: [] });
    if (url.endsWith("/versions?deploy=false")) return success({ id: newVersion });
    if (url.endsWith("/deployments") && options.method === "POST") return success({ id: newDeployment });
    throw new Error("Unexpected request");
  }
  return { calls, base, state, fetcher };
}

test("既存コードと全バインディングを継承して未配信の版を作成する", async () => {
  const mock = createMock();
  const result = await createPreviewAssetVersion(config, files, 7, mock.fetcher);
  assert.equal(result.versionId, newVersion);
  assert.equal(result.previousVersionId, oldVersion);
  assert.equal(mock.calls.length, 4);
  const body = JSON.parse(mock.calls.at(-1).options.body);
  assert.deepEqual(body.modules, mock.base.modules);
  assert.deepEqual(body.bindings, mock.base.bindings.map(binding => ({ name: binding.name, type: "inherit", version_id: oldVersion })));
  assert.deepEqual(body.assets.config, mock.base.assets.config);
  assert.equal(body.assets.jwt, "asset-token");
  assert.equal(mock.calls.some(call => call.url.endsWith("/deployments") && call.options.method === "POST"), false);
});

test("基準版に必要な設定がなければアップロード前に停止する", async () => {
  const mock = createMock();
  mock.base.bindings = [];
  await assert.rejects(() => createPreviewAssetVersion(config, files, 7, mock.fetcher), /不足/);
  assert.equal(mock.calls.length, 2);
});

test("段階配信中は更新を停止する", async () => {
  const mock = createMock();
  mock.state.percentage = 50;
  await assert.rejects(() => createPreviewAssetVersion(config, files, 7, mock.fetcher), /単一/);
  assert.equal(mock.calls.length, 1);
});

test("基準版が変化したら配信切り替えを拒否する", async () => {
  const mock = createMock();
  const prepared = await createPreviewAssetVersion(config, files, 7, mock.fetcher);
  mock.state.deploymentId = newDeployment;
  await assert.rejects(() => activatePreviewAssetVersion(config, prepared, mock.fetcher), /変更/);
  assert.equal(mock.calls.length, 5);
});

test("基準版が一致する場合だけ新しい版を100%配信する", async () => {
  const mock = createMock();
  const prepared = await createPreviewAssetVersion(config, files, 7, mock.fetcher);
  const result = await activatePreviewAssetVersion(config, prepared, mock.fetcher);
  assert.deepEqual(result, { deploymentId: newDeployment, versionId: newVersion });
  assert.deepEqual(JSON.parse(mock.calls.at(-1).options.body), {
    strategy: "percentage",
    versions: [{ version_id: newVersion, percentage: 100 }],
  });
});

test("配信切り替え済みの場合は重複デプロイせず復元する", async () => {
  const mock = createMock();
  const prepared = await createPreviewAssetVersion(config, files, 7, mock.fetcher);
  mock.state.versionId = newVersion;
  mock.state.deploymentId = newDeployment;
  const result = await activatePreviewAssetVersion(config, prepared, mock.fetcher);
  assert.deepEqual(result, { deploymentId: newDeployment, versionId: newVersion });
  assert.equal(mock.calls.length, 5);
});


test("確定記録の保存に失敗したら外部切り替え要求を送信しない", async () => {
  const mock = createMock();
  const prepared = await createPreviewAssetVersion(config, files, 7, mock.fetcher);
  await assert.rejects(() => activatePreviewAssetVersion(config, prepared, mock.fetcher, async () => {
    throw new Error("checkpoint failed");
  }), /checkpoint failed/);
  assert.equal(mock.state.versionId, prepared.previousVersionId);
  assert.equal(mock.calls.filter(call => call.url.endsWith("/deployments") && call.options.method === "POST").length, 0);
});


test("コード更新で既存ヘッダー・設定・Secret継承・全データmanifestを維持する", async () => {
  const mock = createMock();
  mock.base.bindings.push({ name: "STATIC_ASSETS", type: "assets" },
    ...["PUBLICATION_COORDINATOR", "STATIC_ADMIN_KEYS", "STATIC_CODE_UPDATE_KEY", "STATIC_MIGRATION_FREEZE"].map(name => ({ name })));
  const code = Buffer.from("export default {}").toString("base64");
  const manifest = { "/data/catalog.json": { hash: "a".repeat(32), size: 42 } };
  const plan = { manifest, has: () => true, async get() { assert.fail("差分なしのため取得不要"); } };
  const result = await createStaticCodeVersion(config, plan, 7, code, mock.fetcher);
  assert.equal(result.previousVersionId, oldVersion);
  const session = JSON.parse(mock.calls.find(call => call.url.endsWith("assets-upload-session")).options.body);
  assert.deepEqual(session.manifest, manifest);
  const body = JSON.parse(mock.calls.at(-1).options.body);
  assert.equal(body.main_module, "entry.js");
  assert.deepEqual(body.modules, [{ name: "entry.js", content_type: "application/javascript+module", content_base64: code }, mock.base.modules[1]]);
  assert.deepEqual(body.assets.config, mock.base.assets.config);
  assert.deepEqual(body.bindings.find(binding => binding.name === "STATIC_ASSETS"), { name: "STATIC_ASSETS", type: "assets" });
  assert.deepEqual(body.bindings.find(binding => binding.name === "STATIC_CODE_UPDATE_KEY"), { name: "STATIC_CODE_UPDATE_KEY", type: "inherit", version_id: oldVersion });
  assert.equal(mock.calls.some(call => call.url.endsWith("/deployments") && call.options.method === "POST"), false);
});

test("コード更新は署名鍵の継承設定がない版をアップロード前に拒否する", async () => {
  const mock = createMock();
  await assert.rejects(() => createStaticCodeVersion(config, { manifest: {} }, 7, "ZXhwb3J0IHt9", mock.fetcher), /不足/);
  assert.equal(mock.calls.length, 2);
});

test("専用Secretの4項目だけを追加し、既存コード・manifest・バインディングを維持する", async () => {
  const mock = createMock();
  mock.base.bindings.push({ name: "STATIC_ASSETS", type: "assets" },
    ...["PUBLICATION_COORDINATOR", "STATIC_ADMIN_KEYS", "STATIC_CODE_UPDATE_KEY", "STATIC_MIGRATION_FREEZE"].map(name => ({ name })));
  const uid = "auth-writer-" + "a".repeat(32);
  const credentials = { version: 1, projectId: "beyrate-prod", uid, email: uid + "@beyrate-worker.invalid",
    password: "b".repeat(43), apiKey: "c".repeat(30) };
  const manifest = { "/data/catalog.json": { hash: "a".repeat(32), size: 42 } };
  const plan = { manifest, has: () => true, async get() { assert.fail("差分なし"); } };
  await createStaticWriterSecretVersion(config, plan, 7, credentials, mock.fetcher);
  const body = JSON.parse(mock.calls.at(-1).options.body);
  assert.deepEqual(body.modules, mock.base.modules);
  assert.deepEqual(body.assets.config, mock.base.assets.config);
  assert.deepEqual(body.bindings.slice(-4), [
    { name: "PLAYER_AUTH_WRITER_UID", type: "secret_text", text: uid },
    { name: "PLAYER_AUTH_WRITER_EMAIL", type: "secret_text", text: credentials.email },
    { name: "PLAYER_AUTH_WRITER_PASSWORD", type: "secret_text", text: credentials.password },
    { name: "PLAYER_AUTH_WRITER_API_KEY", type: "secret_text", text: credentials.apiKey },
  ]);
  assert.equal(body.bindings.some(binding => binding.name === "STATIC_PLAYER_AUTH_ENABLED"), false);
  assert.deepEqual(JSON.parse(mock.calls.find(call => call.url.endsWith("assets-upload-session")).options.body).manifest, manifest);
  assert.equal(mock.calls.some(call => call.url.endsWith("/deployments") && call.options.method === "POST"), false);
  mock.base.bindings.push({ name: "PLAYER_AUTH_WRITER_UID", type: "secret_text" });
  await assert.rejects(() => createStaticWriterSecretVersion(config, plan, 7, credentials, mock.fetcher), /設定済み/);
});

test("認証有効化は4 Secretを継承し、固定フラグだけを置換する", async () => {
  const mock = createMock();
  mock.base.bindings.push({ name: "STATIC_ASSETS", type: "assets" },
    ...["PUBLICATION_COORDINATOR", "STATIC_ADMIN_KEYS", "STATIC_CODE_UPDATE_KEY", "STATIC_MIGRATION_FREEZE"].map(name => ({ name })),
    ...["UID", "EMAIL", "PASSWORD", "API_KEY"].map(name => ({ name: "PLAYER_AUTH_WRITER_" + name, type: "secret_text" })),
    { name: "STATIC_PLAYER_AUTH_ENABLED", type: "plain_text", text: "false" });
  const manifest = { "/data/catalog.json": { hash: "a".repeat(32), size: 42 } };
  const plan = { manifest, has: () => true, async get() { assert.fail("差分なし"); } };
  await createStaticAuthEnableVersion(config, plan, 7, mock.fetcher);
  const body = JSON.parse(mock.calls.at(-1).options.body);
  assert.deepEqual(body.modules, mock.base.modules);
  assert.deepEqual(body.bindings.filter(binding => binding.name === "STATIC_PLAYER_AUTH_ENABLED"),
    [{ name: "STATIC_PLAYER_AUTH_ENABLED", type: "plain_text", text: "true" }]);
  assert.deepEqual(body.bindings.filter(binding => binding.name.startsWith("PLAYER_AUTH_WRITER_")),
    ["UID", "EMAIL", "PASSWORD", "API_KEY"].map(name => ({ name: "PLAYER_AUTH_WRITER_" + name, type: "inherit", version_id: oldVersion })));
  mock.base.bindings = mock.base.bindings.filter(binding => binding.name !== "PLAYER_AUTH_WRITER_PASSWORD");
  await assert.rejects(() => createStaticAuthEnableVersion(config, plan, 7, mock.fetcher), /不足/);
});

test("通常運用の静的公開はR2バインディングなしで版生成でき、旧公開は拒否する", async () => {
  const mock = createMock();
  mock.base.bindings = mock.base.bindings.filter(binding => binding.name !== "TOURNAMENT_R2");
  const manifest = { "/data/catalog.json": { hash: "a".repeat(32), size: 42 } };
  const plan = { manifest, has: () => true, async get() { assert.fail("差分なし"); } };
  const result = await createStaticCatalogVersion(config, plan, 7, mock.fetcher);
  assert.equal(result.versionId, newVersion);
  const body = JSON.parse(mock.calls.at(-1).options.body);
  assert.ok(!body.bindings.some(binding => binding.name.endsWith("_R2")));
  const previousCalls = mock.calls.length;
  await assert.rejects(() => createPreviewAssetVersion(config, files, 7, mock.fetcher), /旧R2/);
  assert.equal(mock.calls.length, previousCalls + 2);
});

test("R2切離しは既知の2接続のみ除外し、未配信版のコードと全継承名を再確認する", async () => {
  const mock = createMock();
  mock.base.bindings.find(binding => binding.name === "TOURNAMENT_R2").type = "r2_bucket";
  mock.base.bindings.push({ name: "BATTLE_ANALYSIS_R2", type: "r2_bucket" }, { name: "STATIC_ASSETS", type: "assets" },
    ...["PUBLICATION_COORDINATOR", "STATIC_ADMIN_KEYS", "STATIC_CODE_UPDATE_KEY", "STATIC_MIGRATION_FREEZE",
      "STATIC_PLAYER_AUTH_ENABLED", "PLAYER_AUTH_WRITER_UID", "PLAYER_AUTH_WRITER_EMAIL", "PLAYER_AUTH_WRITER_PASSWORD",
      "PLAYER_AUTH_WRITER_API_KEY"].map(name => ({ name })));
  const manifest = { "/data/catalog.json": { hash: "a".repeat(32), size: 42 } };
  const plan = { manifest, has: () => true, async get() { assert.fail("差分なし"); } };
  const code = Buffer.from("export default {}").toString("base64");
  let candidate;
  const fetcher = async (url, options) => {
    if (url.includes("/versions/" + newVersion)) return success(candidate);
    const response = await mock.fetcher(url, options);
    if (url.endsWith("/versions?deploy=false")) {
      const body = JSON.parse(options.body);
      candidate = { id: newVersion, main_module: body.main_module, modules: body.modules, bindings: body.bindings };
    }
    return response;
  };
  await createStaticR2FreeCodeVersion(config, plan, 7, code, fetcher);
  assert.deepEqual(inspectLegacyR2Bindings(candidate), []);
  assert.deepEqual(candidate.bindings.map(binding => binding.name).sort(),
    mock.base.bindings.filter(binding => binding.type !== "r2_bucket").map(binding => binding.name).sort());
  assert.equal(candidate.modules[0].content_base64, code);
  assert.deepEqual(candidate.modules[1], mock.base.modules[1]);
  assert.ok(!mock.calls.some(call => call.url.endsWith("/deployments") && call.options.method === "POST"));
  const incorrect = async (url, options) => {
    if (url.includes("/versions/" + newVersion)) return success({ ...candidate, bindings: candidate.bindings.concat({ name: "TOURNAMENT_R2", type: "r2_bucket" }) });
    return fetcher(url, options);
  };
  await assert.rejects(() => createStaticR2FreeCodeVersion(config, plan, 7, code, incorrect), /一致/);
  mock.base.bindings.push({ name: "OTHER_BUCKET", type: "r2_bucket" });
  await assert.rejects(() => createStaticR2FreeCodeVersion(config, plan, 7, code, fetcher), /想定外/);
});
