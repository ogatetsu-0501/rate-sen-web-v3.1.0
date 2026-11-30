import test from "node:test";
import assert from "node:assert/strict";
import { prepareStaticCatalog } from "../static-data-catalog.mjs";
import { sealAdminAsset } from "../static-admin-crypto.mjs";
import { ADMIN_PLAYERS_PATH } from "../static-player-master.mjs";
import { readStaticPlayerAuth, changeStaticPlayerAuth } from "../static-player-auth-api.mjs";

const keys = { "active-key-id": "admin", keys: { admin: Buffer.alloc(32, 7).toString("base64") } };
const date = "2026-11-01T00:00:00Z";
const master = { "management-id": "0001", "created-by-uid": "owner", "player-name": "非公開名",
  "login-id": "", "firebase-uid": "", "is-login-enabled": true, "is-active": true, "is-anonymous": true,
  "is-rating-participant": true, "created-at": date, "updated-at": date };
const admin = { uid: "owner", role: "admin" };
const root = "projects/test/databases/(default)/documents";
const auth = { "login-id": "new-login", "firebase-uid": "current-uid", "is-login-enabled": false };
const encode = value => Object.fromEntries(Object.entries(value).map(([key, item]) =>
  [key, typeof item === "boolean" ? { booleanValue: item } : { stringValue: item }]));
async function setup(player = master) {
  const content = await sealAdminAsset(ADMIN_PLAYERS_PATH, { version: 1, players: [player] }, keys);
  const prepared = await prepareStaticCatalog(undefined, undefined, 7, { [ADMIN_PLAYERS_PATH]: content });
  return { catalog: prepared.catalog, env: { STATIC_PLAYER_AUTH_ENABLED: "true", STATIC_MIGRATION_FREEZE: "true",
    FIREBASE_PROJECT_ID: "test", STATIC_ASSETS: { async fetch() { return new Response(content); } } } };
}

test("確定選手の所有者だけが現在の認証属性を取得し、古い静的UIDを使用しない", async () => {
  const { env, catalog } = await setup();
  const record = Object.assign({ "management-id": "0001", "created-by-uid": "owner", "updated-at": date }, auth);
  const result = await readStaticPlayerAuth(env, catalog, admin, "token", keys, "0001", async (url, options) => {
    assert.equal(options.headers.authorization, "Bearer token");
    assert.equal(new URL(url).pathname, "/v1/" + root + "/players/0001");
    assert.ok(!new URL(url).searchParams.getAll("mask.fieldPaths").includes("`player-name`"));
    return Response.json({ name: root + "/players/0001", fields: encode(record) });
  });
  assert.deepEqual(result, { revision: 7, "player-id": "0001", auth });
  const noFetch = () => assert.fail("権限外のFirestoreアクセス");
  await assert.rejects(() => readStaticPlayerAuth(env, catalog, { uid: "other", role: "admin" }, "token", keys, "0001", noFetch), { status: 403 });
  await assert.rejects(() => readStaticPlayerAuth(env, catalog, admin, "token", keys, "missing", noFetch), { status: 404 });
});

test("新規選手の認証原本未作成と、旧認証原本の欠落を区別する", async () => {
  const missing = () => new Response(null, { status: 404 });
  const first = await setup();
  assert.deepEqual(await readStaticPlayerAuth(first.env, first.catalog, admin, "token", keys, "0001", missing),
    { revision: 7, "player-id": "0001", auth: null });
  const second = await setup(Object.assign({}, master, auth));
  await assert.rejects(() => readStaticPlayerAuth(second.env, second.catalog, admin, "token", keys, "0001", missing), { status: 409 });
});

test("認証設定の確定はFirestoreだけを更新してリビジョンを変更しない", async () => {
  const { env, catalog } = await setup();
  const calls = [];
  const input = { "player-id": "0001", "login-id": "new-login", "is-login-enabled": true, "expected-auth": null };
  const result = await changeStaticPlayerAuth(env, catalog, admin, "token", keys, "0001", input, async (url, options) => {
    const path = new URL(url).pathname;
    calls.push(path);
    if (path.endsWith(":beginTransaction")) return Response.json({ transaction: "tx" });
    if (path.endsWith(":runQuery")) return Response.json([{ readTime: date }]);
    if (path.endsWith(":commit")) {
      const writes = JSON.parse(options.body).writes;
      assert.equal(writes.length, 1);
      assert.equal(writes[0].update.name, root + "/players/0001");
      return Response.json({});
    }
    assert.fail("unexpected request");
  });
  assert.deepEqual(result, { revision: 7, "player-id": "0001", auth: {
    "login-id": "new-login", "firebase-uid": "", "is-login-enabled": true }, changed: true });
  assert.equal(calls.length, 3);
  await assert.rejects(() => changeStaticPlayerAuth(env, catalog, admin, "token", keys, "0002", input,
    () => assert.fail("対象不一致")), { status: 400 });
});
