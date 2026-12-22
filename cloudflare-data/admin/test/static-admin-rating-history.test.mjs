import assert from "node:assert/strict";
import { test } from "node:test";
import { STATIC_PUBLICATION_PATHS } from "../../../packages/shared/src/static-publication-paths.mjs";
import { readStaticRatingHistory } from "../static-admin-read.mjs";
import { sealAdminAsset } from "../static-admin-crypto.mjs";
import { prepareStaticCatalog } from "../../storage/static-data-catalog.mjs";
import { PublicationRequestError } from "../../publication/publication-errors.mjs";
import { respondWorkerError } from "../../routes/worker-http.mjs";

const path = "/data/admin/rating-history.json";
const actor = { uid: "fixture-admin", role: "admin" };
const request = new Request("https://fixture.invalid" + STATIC_PUBLICATION_PATHS.ratingHistory + "?revision=7");

test("レート履歴の配信読み取り例外だけを固定文にし、従来のHTTP分類と業務エラーは保つ", async () => {
  for (const [reason, status, message] of [
    [new TypeError("synthetic rating history binding detail"), 401, "確定レート履歴を読み取れません。"],
    [new Error("合成設定が不足しています"), 400, "確定レート履歴を読み取れません。"],
    [new PublicationRequestError("既存の合成業務エラー", 409), 409, "既存の合成業務エラー"],
  ]) {
    const assets = { async fetch() { throw reason; } };
    const response = await readStaticRatingHistory(assets, { manifest: { [path]: {} } }, actor, {})
      .catch(error => respondWorkerError(request, {}, error));
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { error: message });
  }
});

test("確定レート履歴の応答、形式エラーと管理者の閲覧範囲は変更しない", async () => {
  const history = { version: 1, resets: [], checkpoints: [] };
  const keys = { "active-key-id": "fixture", keys: { fixture: Buffer.alloc(32, 21).toString("base64") } };
  const text = await sealAdminAsset(path, history, keys);
  const { catalog } = await prepareStaticCatalog(undefined, undefined, 7, { [path]: text });
  let reads = 0;
  const assets = { async fetch(req) {
    reads++;
    assert.equal(this, assets);
    assert.equal(new URL(req.url).pathname, path);
    return new Response(text);
  } };
  await assert.rejects(readStaticRatingHistory(assets, catalog, { ...actor, role: "viewer" }, keys), {
    status: 403, message: "レート履歴の閲覧権限がありません。",
  });
  assert.equal(reads, 0);
  for (const role of ["admin", "super-admin"]) {
    assert.deepEqual(await readStaticRatingHistory(assets, catalog, { ...actor, role }, keys), { revision: 7, history });
  }
  assert.equal(reads, 2);

  const invalidText = await sealAdminAsset(path, { ...history, version: 2 }, keys);
  const { catalog: invalidCatalog } = await prepareStaticCatalog(undefined, undefined, 7, { [path]: invalidText });
  await assert.rejects(readStaticRatingHistory({ fetch: async () => new Response(invalidText) }, invalidCatalog, actor, keys), {
    status: 503, message: "確定レート履歴が不正です。",
  });
});
