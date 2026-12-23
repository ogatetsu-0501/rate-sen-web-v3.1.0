import test from "node:test";
import assert from "node:assert/strict";
import { loadAdminLinkedPlayerIds, loadLinkedPlayerIds, readStaticPersonalScope } from "../static-personal-scope.mjs";
import { buildStaticPlayerMaster, ADMIN_PLAYERS_PATH } from "../static-player-master.mjs";
import { sealAdminAsset } from "../../admin/static-admin-crypto.mjs";
import { prepareStaticCatalog } from "../../storage/static-data-catalog.mjs";

const keys = { "active-key-id": "admin", keys: { admin: Buffer.alloc(32, 3).toString("base64") } };
const date = "2026-11-01T00:00:00Z";
function player(id, name, enabled = true) {
  return { "management-id": id, "player-name": name, "created-by-uid": "owner",
    "login-id": "private-login", "firebase-uid": "", "is-active": true, "is-anonymous": true,
    "is-rating-participant": true, "is-login-enabled": enabled, "created-at": date, "updated-at": date };
}
const players = [player("0001", "変更済みの名前"), player("0002", "共有ログイン選手"), player("0003", "別の匿名者"), player("0004", "無効選手", false)];
const attributes = players.map(p => ({ "management-id": p["management-id"], "created-at": p["created-at"], "is-rating-participant": true }));
const published = { version: 1, players: players.map((p, i) => ({ "player-id": p["management-id"], "public-name": "ユーザー00" + (i + 1), "is-active": true })) };
const statePath = "/data/admin/publication-state.json";
const summary = (id, owner, manager, participants) => ({ path: "/data/admin/tournaments/" + id + ".json",
  tournament: { "tournament-id": id, "owner-uid": owner, "manager-uids": manager, "participant-ids": participants },
  "used-part-ids": [] });

// 管理専用原本と一般向け一覧を別々のファイルとして用意します。
async function setup(entries = [summary("own", "other", ["admin"], ["0001", "0002"]), summary("other", "other", [], ["0003", "0004"])]) {
  const files = {
    [ADMIN_PLAYERS_PATH]: await buildStaticPlayerMaster(published, attributes, players, keys),
    "/data/players.json": JSON.stringify(published),
    "/data/tournaments/index.json": JSON.stringify({ "publish-revision": 7,
      tournaments: entries.map(entry => ({ "tournament-id": entry.tournament["tournament-id"], "participant-ids": entry.tournament["participant-ids"] })) }),
    [statePath]: await sealAdminAsset(statePath, { version: 1, "calculation-players": attributes, "snapshot-catalog": entries }, keys),
  };
  for (const entry of entries) files[entry.path] = await sealAdminAsset(entry.path, {}, keys);
  const prepared = await prepareStaticCatalog(undefined, undefined, 7, files);
  const env = { STATIC_ASSETS: { async fetch(request) {
    const path = new URL(request.url).pathname;
    return Object.hasOwn(files, path) ? new Response(files[path]) : new Response(null, { status: 404 });
  } } };
  return { env, catalog: prepared.catalog };
}

test("一般利用者には現在のUID紐付けに対応する確定表示名だけ返す", async () => {
  const { env, catalog } = await setup();
  const result = await readStaticPersonalScope(env, catalog, { uid: "user", role: "user" }, keys,
    async () => new Set(["0001", "0002", "0004", "missing"]));
  assert.deepEqual(result, { revision: 7, role: null, players: [
    { "management-id": "0001", "player-name": "変更済みの名前" },
    { "management-id": "0002", "player-name": "共有ログイン選手" },
    { "management-id": "0004", "player-name": "無効選手" },
  ], "tournament-ids": ["own", "other"] });
  assert.equal(JSON.stringify(result).includes("private-login"), false);
  assert.equal(JSON.stringify(result).includes("別の匿名者"), false);
});

// 静的原本の設定が有効でも、現在の認証原本にない選手は表示しません。
test("共有アカウントの現在の有効な紐付けだけを使用する", async () => {
  const { env, catalog } = await setup();
  const actor = { uid: "user", role: "user" };
  const result = await readStaticPersonalScope(env, catalog, actor, keys, async () => new Set(["0004"]));
  assert.deepEqual(result.players, [{ "management-id": "0004", "player-name": "無効選手" }]);
  const empty = await readStaticPersonalScope(env, catalog, actor, keys, async () => new Set());
  assert.deepEqual(empty.players, []);
});

test("通常管理者は共同管理大会の参加者、スーパー管理者は全選手を取得する", async () => {
  const { env, catalog } = await setup();
  const noQuery = () => assert.fail("スーパー管理者には一般アカウントの紐付けを取得しない");
  const result = await readStaticPersonalScope(env, catalog, { uid: "admin", role: "admin" }, keys, async () => new Set());
  assert.deepEqual(result["tournament-ids"], ["own"]);
  assert.deepEqual(result["own-player-ids"], []);
  assert.deepEqual(result["managed-tournament-ids"], ["own"]);
  assert.deepEqual(result.players.map(p => p["management-id"]), ["0001", "0002"]);
  const superResult = await readStaticPersonalScope(env, catalog, { uid: "super", role: "super-admin" }, keys, noQuery);
  assert.equal(superResult.players.length, 4);
  assert.deepEqual(superResult["tournament-ids"], ["own", "other"]);
  await assert.rejects(() => readStaticPersonalScope(env, catalog, { uid: "", role: "super-admin" }, keys, noQuery), { status: 403 });
});

test("担当大会がない通常管理者でも本人の過去大会と本人の名前を取得する", async () => {
  const { env, catalog } = await setup();
  const result = await readStaticPersonalScope(env, catalog, { uid: "new-admin", role: "admin" }, keys,
    async () => new Set(["0004"]));
  assert.deepEqual(result["own-player-ids"], ["0004"]);
  assert.deepEqual(result["managed-tournament-ids"], []);
  assert.deepEqual(result["tournament-ids"], ["other"]);
  assert.deepEqual(result.players.map(p => p["management-id"]), ["0004"]);
});
test("未出場の本人も選べるが、未担当大会は取得しない", async () => {
  const { env, catalog } = await setup([summary("outside", "other", [], ["0001","0002"])]);
  const r = await readStaticPersonalScope(env, catalog, { uid: "new-admin", role: "admin" }, keys,
    async () => new Set(["0004"]));
  assert.deepEqual(r.players.map(p => p["management-id"]), ["0004"]);
  assert.deepEqual(r["tournament-ids"], []);
});
test("主担当・共同担当の選手と本人の全履歴を取得し、過去大会の他選手へ閲覧権限を伝播しない", async () => {
  const {env,catalog}=await setup([
    summary("owner", "admin", [], ["0001"]),
    summary("co", "other", ["admin"], ["0002"]),
    summary("history", "other", [], ["0001","0003"]),
    summary("self", "other", [], ["0004"]),
    summary("unrelated", "other", [], ["0003"]),
  ]);
  const r=await readStaticPersonalScope(env,catalog,{uid:"admin",role:"admin"},keys,async()=>new Set(["0004","0002","missing"]));
  assert.deepEqual(r["own-player-ids"],["0002","0004"]);
  assert.deepEqual(r["managed-tournament-ids"],["owner","co"]);
  assert.deepEqual(r["tournament-ids"],["owner","co","history","self"]);
  assert.deepEqual(r.players.map(p=>p["management-id"]),["0002","0004","0001"]);
  assert.equal(JSON.stringify(r).includes("別の匿名者"),false);
});
test("管理者の一般アカウント未登録・停止と通信不良を区別し、登録済み本人のUIDだけ照会する", async()=>{
  const root="projects/test/databases/(default)/documents";
  for(const response of [new Response(null,{status:404}),Response.json({name:root+"/accounts/user",fields:{enabled:{booleanValue:false}}})]){
    let calls=0;
    assert.deepEqual(await loadAdminLinkedPlayerIds("token","test","user",async()=>{calls++;return response;}),new Set());
    assert.equal(calls,1);
  }
  let calls=0;
  const linked=await loadAdminLinkedPlayerIds("token","test","user",async(url,opts)=>{
    calls++;
    assert.equal(opts.headers.authorization,"Bearer token");
    if(calls===1){
      assert.equal(url,"https://firestore.googleapis.com/v1/"+root+"/accounts/user");
      return Response.json({name:root+"/accounts/user",fields:{enabled:{booleanValue:true}}});
    }
    assert.ok(url.endsWith(":runQuery"));
    return Response.json([linkedRow("0001")]);
  });
  assert.deepEqual(linked,new Set(["0001"]));assert.equal(calls,2);
  await assert.rejects(loadAdminLinkedPlayerIds("token","test","user",async()=>new Response(null,{status:503})),{status:503});
});
function linkedRow(id, uid = "user", enabled = true) {
  return { document: { name: "projects/test/databases/(default)/documents/players/" + id, fields: {
    "management-id": { stringValue: id }, "firebase-uid": { stringValue: uid }, "is-login-enabled": { booleanValue: enabled },
  } } };
}

test("認証紐付けは本人UIDと明示有効の条件で照会し、表示名を取得しない", async () => {
  const ids = await loadLinkedPlayerIds("token", "test", "user", async (url, options) => {
    assert.equal(url, "https://firestore.googleapis.com/v1/projects/test/databases/(default)/documents:runQuery");
    assert.equal(options.headers.authorization, "Bearer token");
    assert.equal(options.redirect, "error");
    const query = JSON.parse(options.body).structuredQuery;
    assert.deepEqual(query.from, [{ collectionId: "players" }]);
    assert.deepEqual(query.where.compositeFilter.filters.map(item => item.fieldFilter.value), [{ stringValue: "user" }, { booleanValue: true }]);
    assert.equal(JSON.stringify(query.select).includes("player-name"), false);
    return Response.json([linkedRow("0001"), linkedRow("0002"), { readTime: date }]);
  });
  assert.deepEqual(ids, new Set(["0001", "0002"]));
});

test("他UID・無効選手・重複・不正応答を拒否する", async () => {
  for (const rows of [[linkedRow("0001", "other")], [linkedRow("0001", "user", false)], [linkedRow("0001"), linkedRow("0001")], [{ error: {} }]]) {
    await assert.rejects(() => loadLinkedPlayerIds("token", "test", "user", async () => Response.json(rows)), { status: 503 });
  }
  await assert.rejects(() => loadLinkedPlayerIds("token", "test", "user", async () => new Response(null, { status: 403 })), { status: 503 });
});
