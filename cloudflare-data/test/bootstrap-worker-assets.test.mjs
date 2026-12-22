import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { collectBootstrapAssets, verifyBootstrapDeployment, createBootstrapBucket } from "../migration/bootstrap-worker-assets.mjs";
import { bootstrapErrorDiagnostic } from "../migration/bootstrap-worker-command.mjs";
import { writeBootstrapBackup, assertBootstrapBackup } from "../bootstrap-worker-cli.mjs";
import { buildAssetManifest } from "../../packages/shared/src/asset-manifest.mjs";

const config = { accountId: "a".repeat(32), apiToken: "test-secret" };
const revision = 7;
const base = { versionId: "00000000-0000-4000-8000-000000000001", deploymentId: "00000000-0000-4000-8000-000000000002" };
const next = { versionId: "00000000-0000-4000-8000-000000000003", deploymentId: "00000000-0000-4000-8000-000000000004" };
const indexPath = "/data/tournaments/index.json";
const tournamentPath = "/data/tournaments/2026-11/sample.json";
const candidateKey = "preview/publications/candidates/test.json";
const headers = "/data/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=60\n";

/** Cloudflare API/R2/配信URLを分離して模擬し、本番サービスへは接続しません。 */
async function setup() {
  const files = {
    "/data/players.json": '{"players":[]}', "/data/parts.json": '{"parts":[]}',
    "/data/notices.json": '{"notices":[]}', "/data/rating-state.json": '{"players":{}}',
    "/data/statistics.json": '{"cumulative":{}}', [tournamentPath]: '{"private-data":{}}',
    [indexPath]: JSON.stringify({ "publish-revision": revision, tournaments: [
      { "tournament-id": "sample", "held-on": "2026-11-26", "asset-path": tournamentPath },
    ] }),
  };
  const prepared = await buildAssetManifest(files);
  const published = new Map(Object.entries(files));
  published.set("/data/health.json", Buffer.from(prepared.contents.get(prepared.manifest["/data/health.json"].hash), "base64").toString("utf8"));
  const head = { revision, status: "published", "published-revision": revision, "candidate-key": candidateKey,
    "published-candidate-key": candidateKey, "version-id": base.versionId, "deployment-id": base.deploymentId };
  const candidate = { revision, files };
  let active = base;
  let etag = '"etag-1"';
  let currentHeaders = headers;
  let migrated = false;
  const calls = [];
  async function fetcher(url, options) {
    const parsed = new URL(url);
    calls.push({ url: parsed, options });
    assert.equal(options.method ?? "GET", "GET");
    assert.equal(options.redirect ?? "error", "error");
    if (parsed.hostname === "api.cloudflare.com") {
      assert.equal(options.headers.authorization, "Bearer test-secret");
      if (parsed.pathname.endsWith("/deployments")) return Response.json({ success: true, result: {
        deployments: [{ id: active.deploymentId, versions: [{ version_id: active.versionId, percentage: 100 }] }],
      } });
      if (parsed.pathname.includes("/workers/versions/") || parsed.pathname.includes("/versions/")) {
        return Response.json({ success: true, result: {
          id: active.versionId, bindings: migrated ? [{ name: "PUBLICATION_COORDINATOR" }, { name: "STATIC_ASSETS" }] : [],
          modules: [{ name: "_headers", content_type: "text/plain", content_base64: Buffer.from(currentHeaders).toString("base64") }],
        } });
      }
      if (parsed.pathname.endsWith("/objects/preview/publications/current.json")) return Response.json(head, { headers: { etag } });
      if (parsed.pathname.endsWith("/objects/" + candidateKey)) return Response.json(candidate);
      return new Response(null, { status: 404 });
    }
    assert.equal(parsed.hostname, "beyrate-data-preview.ogatetsushop.workers.dev");
    assert.equal(Object.hasOwn(options.headers, "authorization"), false);
    assert.ok(parsed.searchParams.get("bootstrap-check"));
    return published.has(parsed.pathname) ? new Response(published.get(parsed.pathname)) : new Response(null, { status: 404 });
  }
  return { files, head, candidate, published, fetcher, calls, changeEtag: () => { etag = '"etag-2"'; },
    changeHeaders: () => { currentHeaders += "# changed\n"; }, deploy: () => { active = next; migrated = true; } };
}

test("初回更新前に全JSON・ヘルスチェック・既存ヘッダーを完全退避し、秘密情報は含めない", async () => {
  const mock = await setup();
  const snapshot = await collectBootstrapAssets(config, revision, mock.fetcher);
  assert.deepEqual(snapshot.files, Object.fromEntries(mock.published));
  assert.equal(snapshot.headers, headers);
  assert.deepEqual(snapshot.report.active, base);
  assert.match(snapshot.report["backup-digest"], /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(snapshot).includes(config.apiToken), false);
  const second = await collectBootstrapAssets(config, revision, mock.fetcher);
  assert.equal(snapshot.report["backup-digest"], second.report["backup-digest"]);
  mock.deploy();
  assert.deepEqual(await verifyBootstrapDeployment(config, snapshot.report, mock.fetcher), {
    revision, active: next, "file-count": mock.published.size, status: "verified",
  });
});

test("配信中JSONの破損・欠落、確定元不一致、予約中、DO導入済みを拒否する", async () => {
  const mock = await setup();
  mock.published.set(tournamentPath, '{"changed":true}');
  await assert.rejects(() => collectBootstrapAssets(config, revision, mock.fetcher), /一致/);
  mock.published.delete(tournamentPath);
  await assert.rejects(() => collectBootstrapAssets(config, revision, mock.fetcher), /取得/);
  mock.published.set(tournamentPath, mock.files[tournamentPath]);
  mock.head["version-id"] = next.versionId;
  await assert.rejects(() => collectBootstrapAssets(config, revision, mock.fetcher), /実配信版/);
  mock.head["version-id"] = base.versionId;
  mock.head["publication-reservation"] = { "expires-at": Date.now() + 60000 };
  await assert.rejects(() => collectBootstrapAssets(config, revision, mock.fetcher), /予約/);
  delete mock.head["publication-reservation"];
  mock.candidate.files["/data/admin/players.json"] = "{}";
  await assert.rejects(() => collectBootstrapAssets(config, revision, mock.fetcher), /一覧/);
  delete mock.candidate.files["/data/admin/players.json"];
  mock.deploy();
  await assert.rejects(() => collectBootstrapAssets(config, revision, mock.fetcher), /初回DO/);
});

test("更新後のヘッダー変更・R2変更・更新前の照合は拒否する", async () => {
  const mock = await setup();
  const snapshot = await collectBootstrapAssets(config, revision, mock.fetcher);
  await assert.rejects(() => verifyBootstrapDeployment(config, snapshot.report, mock.fetcher), /導入済み/);
  mock.deploy();
  mock.changeHeaders();
  await assert.rejects(() => verifyBootstrapDeployment(config, snapshot.report, mock.fetcher), /ヘッダー/);
  mock.changeEtag();
  await assert.rejects(() => verifyBootstrapDeployment(config, snapshot.report, mock.fetcher), /R2が変更/);
});

test("退避フォルダを上書きせず、余分なファイル・内容変更を検出する", async () => {
  const mock = await setup();
  const snapshot = await collectBootstrapAssets(config, revision, mock.fetcher);
  const root = await mkdtemp(join(tmpdir(), "beyrate-bootstrap-test-"));
  const output = join(root, "backup");
  try {
    await writeBootstrapBackup(output, snapshot);
    assert.equal(await readFile(join(output, "assets", "_headers"), "utf8"), headers);
    await assertBootstrapBackup(output, snapshot);
    await assert.rejects(() => writeBootstrapBackup(output, snapshot), { code: "EEXIST" });
    const extra = join(output, "assets", "unexpected.json");
    await writeFile(extra, "{}");
    await assert.rejects(() => assertBootstrapBackup(output, snapshot), /一覧/);
    await rm(extra);
    await writeFile(join(output, "assets", "data", "players.json"), "{}");
    await assert.rejects(() => assertBootstrapBackup(output, snapshot), /変更/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("R2の任意パスや別バケットへのアクセスを許可しない", async () => {
  const mock = await setup();
  const bucket = createBootstrapBucket(config, mock.fetcher);
  await assert.rejects(() => bucket.get("../secret.json"), /キー/);
  await assert.rejects(() => bucket.get("data/private.json"), /キー/);
  assert.equal(mock.calls.length, 0);
});

test("退避CLIは欠落した公開JSONのパスを内部照合にだけ残す", async () => {
  const mock = await setup();
  mock.published.delete(tournamentPath);
  await assert.rejects(() => collectBootstrapAssets(config, revision, mock.fetcher), error => {
    assert.ok(error.message.includes(tournamentPath));
    assert.equal(bootstrapErrorDiagnostic(error), "配信中のJSONを取得できません。");
    return true;
  });
});
