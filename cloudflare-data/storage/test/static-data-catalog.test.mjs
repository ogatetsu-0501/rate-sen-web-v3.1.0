import test from "node:test";
import assert from "node:assert/strict";
import { prepareStaticCatalog, readStaticCatalog, readCatalogAsset, CATALOG_PATH } from "../static-data-catalog.mjs";
import { uploadPreparedPreviewAssets } from "../static-assets-upload.mjs";
import { sealAdminAsset, openAdminAsset, loadAdminKeyDocument } from "../../admin/static-admin-crypto.mjs";

const players = "/data/players.json";
const parts = "/data/parts.json";
const notices = "/data/notices.json";
const adminPath = "/data/admin/players.json";
const original = { [players]: '{"players":[]}', [parts]: '{"parts":[]}' };
const keys = { "active-key-id": "admin-v1", keys: { "admin-v1": Buffer.alloc(32, 21).toString("base64") } };
const publicKeys = { "active-key-id": "public-v1", keys: { "public-v1": Buffer.alloc(32, 17).toString("base64") } };

function mockAssets(files) {
  const calls = [];
  return { calls, async fetch(request) {
    const path = new URL(request.url).pathname;
    calls.push(path);
    return Object.hasOwn(files, path) ? new Response(files[path]) : new Response(null, { status: 404 });
  } };
}

test("全パスの一覧を保持し、変更がないファイルは取得も再ハッシュもしない", async () => {
  const initial = await prepareStaticCatalog(undefined, undefined, 7, original);
  const assets = mockAssets({ ...original, [CATALOG_PATH]: JSON.stringify(initial.catalog) });
  const current = await readStaticCatalog(assets, { revision: 7, "catalog-digest": initial["catalog-digest"] });
  const next = await prepareStaticCatalog(assets, current, 8, { [notices]: '{"notices":[]}' });
  assert.deepEqual(assets.calls, [CATALOG_PATH]);
  assert.deepEqual(next.manifest[players], initial.manifest[players]);
  assert.deepEqual(next.manifest[parts], initial.manifest[parts]);
  assert.equal(Object.keys(next.manifest).length, 5);
  assert.equal(next.catalog.revision, 8);
  assert.equal(Object.hasOwn(next.catalog.manifest, CATALOG_PATH), false);
  assert.notEqual(next["catalog-digest"], initial["catalog-digest"]);
  const hash = next.manifest[players].hash;
  assert.equal(next.has(hash), true);
  assert.equal(await next.get(hash), Buffer.from(original[players]).toString("base64"));
  assert.deepEqual(assets.calls, [CATALOG_PATH, players]);
});

test("古いWorker版の一覧・改ざんされたファイル・不正な削除を拒否する", async () => {
  const initial = await prepareStaticCatalog(undefined, undefined, 7, original);
  const assets = mockAssets({ [CATALOG_PATH]: JSON.stringify(initial.catalog), [players]: '{"players":["changed"]}' });
  await assert.rejects(() => readStaticCatalog(assets, { revision: 8, "catalog-digest": "a".repeat(64) }), /一致/);
  await assert.rejects(() => readStaticCatalog(assets, { revision: 8, "catalog-digest": initial["catalog-digest"] }), /一覧が不正/);
  await assert.rejects(() => readCatalogAsset(assets, initial.catalog, players), /内容が一致/);
  await assert.rejects(() => readCatalogAsset(assets, initial.catalog, "/api/private"), /参照が不正/);
  await assert.rejects(() => prepareStaticCatalog(assets, initial.catalog, 8, {}, ["/data/health.json"]), /削除対象/);
  await assert.rejects(() => prepareStaticCatalog(assets, initial.catalog, 9, {}), /入力が不正/);
  const removed = await prepareStaticCatalog(assets, initial.catalog, 8, {}, [parts]);
  assert.equal(Object.hasOwn(removed.manifest, parts), false);
  assert.equal(Object.hasOwn(removed.manifest, players), true);
});

test("Cloudflareが差分だけ要求する場合、旧ファイルの実体取得はゼロ", async () => {
  const initial = await prepareStaticCatalog(undefined, undefined, 7, original);
  const assets = mockAssets(original);
  const next = await prepareStaticCatalog(assets, initial.catalog, 8, { [notices]: '{"notices":[]}' });
  const hash = next.manifest[notices].hash;
  let calls = 0;
  const response = await uploadPreparedPreviewAssets({ accountId: "a".repeat(32), apiToken: "token" }, next, async (_url, options) => {
    calls++;
    if (calls === 1) {
      assert.deepEqual(JSON.parse(options.body).manifest, next.manifest);
      return Response.json({ success: true, result: { jwt: "session", buckets: [[hash]] } });
    }
    assert.equal(await options.body.get(hash).text(), Buffer.from('{"notices":[]}').toString("base64"));
    return Response.json({ success: true, result: { jwt: "complete" } }, { status: 201 });
  });
  assert.equal(response.uploadedCount, 1);
  assert.equal(response.fileCount, 5);
  assert.deepEqual(assets.calls, []);
});

test("管理者専用の暗号化JSONは一般鍵で復号できず、別パスへの流用も拒否する", async () => {
  const document = loadAdminKeyDocument({ STATIC_ADMIN_KEYS: JSON.stringify(keys) }, publicKeys);
  const secret = { players: [{ "player-name": "匿名者の本名", "owner-uid": "private-owner" }] };
  const text = await sealAdminAsset(adminPath, secret, document);
  assert.equal(text.includes("匿名者の本名"), false);
  assert.equal(text.includes("private-owner"), false);
  assert.deepEqual(await openAdminAsset(adminPath, text, document), secret);
  await assert.rejects(() => openAdminAsset(adminPath, text, { keys: { "admin-v1": publicKeys.keys["public-v1"] } }));
  await assert.rejects(() => openAdminAsset("/data/admin/rating-history.json", text, document));
  await assert.rejects(() => prepareStaticCatalog(undefined, undefined, 1, { [adminPath]: JSON.stringify(secret) }), /暗号化形式/);
  const next = await prepareStaticCatalog(undefined, undefined, 1, { [adminPath]: text });
  assert.equal(Object.hasOwn(next.manifest, adminPath), true);
  const tampered = JSON.parse(text);
  tampered["private-data"].name = "匿名者の本名";
  await assert.rejects(() => prepareStaticCatalog(undefined, undefined, 1, { [adminPath]: JSON.stringify(tampered) }), /暗号化形式/);
});

test("管理鍵と一般鍵のIDまたは鍵本体の重複を拒否する", () => {
  for (const document of [
    { "active-key-id": "admin-v1", keys: { "admin-v1": publicKeys.keys["public-v1"] } },
    { "active-key-id": "public-v1", keys: { "public-v1": keys.keys["admin-v1"] } },
  ]) {
    assert.throws(() => loadAdminKeyDocument({ STATIC_ADMIN_KEYS: JSON.stringify(document) }, publicKeys), /分離/);
  }
  assert.throws(() => loadAdminKeyDocument({}, publicKeys), /不足/);
});

test("公開番号は正の安全整数で、連続した更新番号だけを受け付ける", async () => {
  const first = await prepareStaticCatalog(undefined, undefined, 1, original);
  for (const revision of [0, -1, 1.5, "1", Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(() => prepareStaticCatalog(undefined, undefined, revision, original), /入力が不正/);
  }
  for (const revision of [1, 3]) {
    await assert.rejects(() => prepareStaticCatalog(undefined, first.catalog, revision, {}), /入力が不正/);
  }
  const next = await prepareStaticCatalog(undefined, first.catalog, 2, {});
  assert.equal(next.catalog.revision, 2);
  const highest = await prepareStaticCatalog(undefined, undefined, Number.MAX_SAFE_INTEGER, original);
  assert.equal(highest.catalog.revision, Number.MAX_SAFE_INTEGER);
});
