import assert from "node:assert/strict";
import { test } from "node:test";
import { readStaticRatingHistory } from "../static-admin-read.mjs";
import { sealAdminAsset } from "../static-admin-crypto.mjs";
import { prepareStaticCatalog } from "../../storage/static-data-catalog.mjs";
import { respondWorkerError } from "../../routes/worker-http.mjs";

const path = "/data/admin/rating-history.json";
const keys = { "active-key-id": "fixture", keys: { fixture: Buffer.alloc(32, 21).toString("base64") } };
const admin = { uid: "fixture-admin", role: "admin" };

test("権限のある管理者はカタログと一致する確定レート履歴を復号できる", async () => {
  const history = { version: 1, resets: [], checkpoints: [] };
  const text = await sealAdminAsset(path, history, keys);
  const { catalog } = await prepareStaticCatalog(undefined, undefined, 7, { [path]: text });
  const assets = { fetch: async request => {
    assert.equal(new URL(request.url).pathname, path);
    return new Response(text);
  } };
  assert.deepEqual(await readStaticRatingHistory(assets, catalog, admin, keys), { revision: 7, history });
});

test("確定レート履歴の配信元停止、欠落、内容不一致を固定の503にする", async () => {
  const text = await sealAdminAsset(path, { version: 1, resets: [], checkpoints: [] }, keys);
  const { catalog } = await prepareStaticCatalog(undefined, undefined, 7, { [path]: text });
  const request = new Request("https://local.example.test/history");
  for (const fetch of [
    async () => { throw new Error("synthetic outage detail"); },
    async () => new Response(null, { status: 404 }),
    async () => new Response("synthetic stale content"),
  ]) {
    const response = await readStaticRatingHistory({ fetch }, catalog, admin, keys)
      .catch(error => respondWorkerError(request, {}, error));
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { error: "確定レート履歴を読み取れません。" });
  }
});

test("閲覧権限がない場合は読み取りを開始せず403を維持する", async () => {
  const assets = { fetch: () => assert.fail("fixture fetch should not start") };
  await assert.rejects(readStaticRatingHistory(assets, {}, { uid: "fixture", role: "player" }, keys), { status: 403 });
});
