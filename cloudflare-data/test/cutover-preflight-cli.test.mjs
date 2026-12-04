import test from "node:test";
import assert from "node:assert/strict";
import { inspectCutover } from "../cutover-preflight-cli.mjs";

const config = { accountId: "a".repeat(32), apiToken: "private-token" };
const active = { versionId: "00000000-0000-4000-8000-000000000001", deploymentId: "00000000-0000-4000-8000-000000000002" };
function setup() {
  const state = {
    bindings: [{ name: "STATIC_ASSETS", type: "assets" },
      ...["TOURNAMENT_R2", "BATTLE_ANALYSIS_R2"].map(name => ({ name, type: "r2_bucket" }))],
    head: { revision: 1, status: "published", "published-revision": 1,
      "version-id": active.versionId, "deployment-id": active.deploymentId },
    index: { "publish-revision": 1, tournaments: [] }, catalog: null, changeEtag: false,
  };
  let headReads = 0;
  const fetcher = async (url, options) => {
    assert.equal(options.method ?? "GET", "GET");
    assert.equal(options.redirect, "error");
    const parsed = new URL(url);
    if (parsed.hostname === "api.cloudflare.com") {
      assert.equal(options.headers.authorization, "Bearer private-token");
      if (parsed.pathname.endsWith("/deployments")) return Response.json({ success: true, result: { deployments: [
        { id: active.deploymentId, versions: [{ version_id: active.versionId, percentage: 100 }] }] } });
      if (parsed.pathname.includes("/versions/")) return Response.json({ success: true, result: { id: active.versionId, bindings: state.bindings } });
      assert.ok(parsed.pathname.endsWith("/objects/preview/publications/current.json"));
      headReads += 1;
      return Response.json(state.head, { headers: { etag: state.changeEtag && headReads > 1 ? '"new"' : '"old"' } });
    }
    assert.equal(parsed.hostname, "beyrate-data-preview.ogatetsushop.workers.dev");
    assert.ok(!options.headers);
    const data = parsed.pathname.endsWith("/catalog.json") ? state.catalog : state.index;
    return data ? Response.json(data) : new Response(null, { status: 404 });
  };
  return { state, fetcher };
}

test("旧確定版と実配信を読み取りだけで点検し、認証情報を返さない", async () => {
  const { fetcher } = setup();
  const result = await inspectCutover(config, fetcher);
  assert.equal(result.status, "inspected");
  assert.equal(result["next-check"], "prepare-bootstrap-backup");
  assert.equal(result["legacy-revision"], 1);
  assert.ok(!JSON.stringify(result).includes(config.apiToken));
});

test("stagedや公開一覧欠落は切替条件不足として停止する", async () => {
  const { state, fetcher } = setup();
  state.head.status = "staged";
  state.index = null;
  const result = await inspectCutover(config, fetcher);
  assert.equal(result.status, "blocked");
  assert.ok(result.blockers.includes("legacy-source-not-published"));
  assert.ok(result.blockers.includes("legacy-index-revision-mismatch"));
});

test("DO導入済み・静的移行済みなら旧R2原本の公開状態を切替条件にしない", async () => {
  const { state, fetcher } = setup();
  state.bindings = [{ name: "STATIC_ASSETS", type: "assets" }, { name: "PUBLICATION_COORDINATOR" },
    { name: "STATIC_MIGRATION_FREEZE", text: "true" },
    ...["CF_ACCOUNT_ID", "CF_API_TOKEN", "STATIC_ADMIN_KEYS", "STATIC_CODE_UPDATE_KEY"].map(name => ({ name, type: "secret_text" }))];
  state.catalog = { version: 1, revision: 2, manifest: {} };
  state.index["publish-revision"] = 2;
  const result = await inspectCutover(config, fetcher);
  assert.equal(result.status, "inspected");
  assert.equal(result["next-check"], "verify-static-backup-and-auth-state");
  assert.deepEqual(result["r2-bindings"], []);
});

test("点検中に原本が変わったら判断結果を返さない", async () => {
  const { state, fetcher } = setup();
  state.changeEtag = true;
  await assert.rejects(() => inspectCutover(config, fetcher), /変更/);
});
