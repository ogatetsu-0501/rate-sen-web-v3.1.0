import test from "node:test";
import assert from "node:assert/strict";
import { prepareStaticCatalog } from "../storage/static-data-catalog.mjs";
import { sealAdminAsset } from "../admin/static-admin-crypto.mjs";
import { ADMIN_PLAYERS_PATH } from "../players/static-player-master.mjs";
import { readStaticPlayerAuth, changeStaticPlayerAuth } from "../auth/static-player-auth-api.mjs";

const keys = { "active-key-id": "admin", keys: { admin: Buffer.alloc(32, 7).toString("base64") } };
const date = "2026-11-01T00:00:00Z";
const master = { "management-id": "0001", "created-by-uid": "owner", "player-name": "非公開名",
  "login-id": "", "firebase-uid": "", "is-login-enabled": true, "is-active": true, "is-anonymous": true,
  "is-rating-participant": true, "created-at": date, "updated-at": date };
const admin = { uid: "owner", role: "admin" };
const writer = async () => "writer-token";
const root = "projects/test/databases/(default)/documents";
const auth = { "login-id": "new-login", "firebase-uid": "current-uid", "is-login-enabled": false };
const encode = value => Object.fromEntries(Object.entries(value).map(([key, item]) =>
  [key, typeof item === "boolean" ? { booleanValue: item } : { stringValue: item }]));
function metadataResponse(url, ids) {
  const path = new URL(url).pathname;
  if (path.endsWith("/control-users/owner")) return Response.json({ name: root + "/control-users/owner", updateTime: date, fields: encode({ enabled: true, role: "admin" }) });
  if (path.endsWith("/system-config/player-auth-registry")) return Response.json({ name: root + "/system-config/player-auth-registry", updateTime: date, fields: {
    "player-ids": { arrayValue: { values: ids.map(id => ({ stringValue: id })) } }, "last-added-id": { stringValue: "" },
  } });
}

async function setup(player = master) {
  const content = await sealAdminAsset(ADMIN_PLAYERS_PATH, { version: 1, players: [player] }, keys);
  const prepared = await prepareStaticCatalog(undefined, undefined, 7, { [ADMIN_PLAYERS_PATH]: content });
  return { catalog: prepared.catalog, env: { STATIC_PLAYER_AUTH_ENABLED: "true", STATIC_MIGRATION_FREEZE: "true",
    FIREBASE_PROJECT_ID: "test", STATIC_ASSETS: { async fetch() { return new Response(content); } } } };
}

test("確定選手の所有者だけが現在の認証属性を取得し、古い静的UIDを使用しない", async () => {
  const { env, catalog } = await setup();
  const record = Object.assign({ "management-id": "0001", "created-by-uid": "owner", "updated-at": date }, auth);
  const result = await readStaticPlayerAuth(env, catalog, admin, keys, "0001", async (url, options) => {
    assert.equal(options.headers.authorization, "Bearer writer-token");
    const metadata = metadataResponse(url, ["0001"]);
    if (metadata) return metadata;
    assert.equal(new URL(url).pathname, "/v1/" + root + "/players/0001");
    assert.ok(!new URL(url).searchParams.getAll("mask.fieldPaths").includes("`player-name`"));
    return Response.json({ name: root + "/players/0001", fields: encode(record) });
  }, writer);
  assert.deepEqual(result, { revision: 7, "player-id": "0001", auth });
  const noFetch = () => assert.fail("権限外のFirestoreアクセス");
  await assert.rejects(() => readStaticPlayerAuth(env, catalog, { uid: "other", role: "admin" }, keys, "0001", noFetch), { status: 403 });
  await assert.rejects(() => readStaticPlayerAuth(env, catalog, admin, keys, "missing", noFetch), { status: 404 });
});

test("新規選手の認証原本未作成と、旧認証原本の欠落を区別する", async () => {
  const missing = url => metadataResponse(url, []) ?? new Response(null, { status: 404 });
  const first = await setup();
  assert.deepEqual(await readStaticPlayerAuth(first.env, first.catalog, admin, keys, "0001", missing, writer),
    { revision: 7, "player-id": "0001", auth: null });
  const second = await setup(Object.assign({}, master, auth));
  await assert.rejects(() => readStaticPlayerAuth(second.env, second.catalog, admin, keys, "0001", missing, writer), { status: 409 });
  // v2では静的認証値が空でも、作成済み一覧にある欠落を拒否します。
  const missingRegistered = url => metadataResponse(url, ["0001"]) ?? new Response(null, { status: 404 });
  await assert.rejects(() => readStaticPlayerAuth(first.env, first.catalog, admin, keys, "0001", missingRegistered, writer), { status: 409 });
});

test("認証設定の確定はFirestoreだけを更新してリビジョンを変更しない", async () => {
  const { env, catalog } = await setup();
  const calls = [];
  const input = { "player-id": "0001", "login-id": "new-login", "is-login-enabled": true, "expected-auth": null };
  const result = await changeStaticPlayerAuth(env, catalog, admin, keys, "0001", input, async (url, options) => {
    const path = new URL(url).pathname;
    calls.push(path);
    assert.equal(options.headers.authorization, "Bearer writer-token");
    const metadata = metadataResponse(url, []);
    if (metadata) return metadata;
    if (path.endsWith(":runQuery")) return Response.json([{ readTime: date }]);
    if (path.endsWith(":commit")) {
      const writes = JSON.parse(options.body).writes;
      assert.equal(writes.length, 3);
      assert.deepEqual(writes[2], {verify: root + "/control-users/owner", currentDocument: {updateTime:date}});
      assert.equal(writes[0].update.name, root + "/players/0001");
      return Response.json({});
    }
    assert.fail("unexpected request");
  }, writer);
  assert.deepEqual(result, { revision: 7, "player-id": "0001", auth: {
    "login-id": "new-login", "firebase-uid": "", "is-login-enabled": true }, changed: true });
  assert.equal(calls.length, 4);
  await assert.rejects(() => changeStaticPlayerAuth(env, catalog, admin, keys, "0002", input,
    () => assert.fail("対象不一致")), { status: 400 });
});

test("専用認証に失敗した場合は管理者トークンへ代替せず、Firestore更新を開始しない", async () => {
  const { env, catalog } = await setup();
  const input = { "player-id": "0001", "login-id": "new-login", "is-login-enabled": true, "expected-auth": null };
  await assert.rejects(() => changeStaticPlayerAuth(env, catalog, admin, keys, "0001", input,
    () => assert.fail("Firestoreアクセス禁止"), async () => { throw new Error("専用認証失敗"); }), /専用認証失敗/);
  // 未設定の実ローダーもネットワークアクセス前に停止します。
  await assert.rejects(() => changeStaticPlayerAuth(env, catalog, admin, keys, "0001", input,
    () => assert.fail("未設定での通信禁止")), { status: 503 });
});

test("担当外・未公開選手に対して専用認証を開始しない", async () => {
  const { env, catalog } = await setup();
  const noAccess = () => assert.fail("専用認証またはFirestoreアクセス禁止");
  await assert.rejects(() => readStaticPlayerAuth(env, catalog, { uid: "other", role: "admin" }, keys, "0001", noAccess, noAccess), { status: 403 });
  await assert.rejects(() => readStaticPlayerAuth(env, catalog, admin, keys, "missing", noAccess, noAccess), { status: 404 });
});
