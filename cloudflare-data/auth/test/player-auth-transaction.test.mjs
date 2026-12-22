import test from "node:test";
import assert from "node:assert/strict";
import { updatePlayerAuthentication } from "../player-auth-transaction.mjs";

const root = "projects/test/databases/(default)/documents";
const admin = { uid: "owner", role: "admin" };
const master = { "management-id": "0001", "created-by-uid": "owner", "player-name": "非公開名" };
const record = { "management-id": "0001", "created-by-uid": "owner", "login-id": "shared", "firebase-uid": "uid",
  "is-login-enabled": true, "updated-at": "2026-11-01T00:00:00Z" };
const input = { "player-id": "0001", "login-id": "shared", "is-login-enabled": false,
  "expected-auth": { "login-id": "shared", "firebase-uid": "uid", "is-login-enabled": true } };
const version = "2026-11-01T00:00:00.123456Z";
const fields = value => Object.fromEntries(Object.entries(value).map(([key, entry]) =>
  [key, typeof entry === "boolean" ? { booleanValue: entry } : { stringValue: entry }]));

function mock({ rows = [record], failCommit = false, throwCommit = false, account = { "player-id": "0001", enabled: true },
  registryIds = rows.map(row => row["management-id"]), currentRole = "admin", enabled = true, missingVersion = false, stalePrecondition = false } = {}) {
  const calls = [];
  return { calls, async fetcher(url, options) {
    assert.equal(options.headers.authorization, "Bearer token");
    assert.equal(options.redirect, "error");
    const body = options.body ? JSON.parse(options.body) : undefined;
    const path = new URL(url).pathname;
    calls.push({ path, body });
    if (path.endsWith("/control-users/owner")) {
      assert.equal(new URL(url).searchParams.has("transaction"), false);
      return Response.json({ name: root + "/control-users/owner", updateTime: missingVersion ? undefined : version, fields: fields({ enabled, role: currentRole }) });
    }
    if (path.endsWith("/system-config/player-auth-registry")) {
      assert.equal(new URL(url).searchParams.has("transaction"), false);
      return Response.json({ name: root + "/system-config/player-auth-registry", updateTime: version, fields: {
        "player-ids": { arrayValue: { values: registryIds.map(id => ({ stringValue: id })) } },
        "last-added-id": { stringValue: "" },
      } });
    }
    if (path.endsWith(":runQuery")) {
      assert.equal(Object.hasOwn(body, "transaction"), false);
      assert.equal(JSON.stringify(body.structuredQuery.select).includes("player-name"), false);
      return Response.json(rows.map(row => ({ document: { name: root + "/players/" + row["management-id"], updateTime: version, fields: fields(row) } })));
    }
    if (path.endsWith("/accounts/uid")) {
      assert.equal(new URL(url).searchParams.has("transaction"), false);
      return Response.json({ name: root + "/accounts/uid", updateTime: version, fields: fields(account) });
    }
    if (path.endsWith(":commit")) {
      assert.equal(Object.hasOwn(body, "transaction"), false);
      if (throwCommit) throw new Error("network");
      if (stalePrecondition) return Response.json({error:{status:"FAILED_PRECONDITION"}}, {status:400});
      return new Response(null, { status: failCommit ? 409 : 200 });
    }
    assert.fail("Unexpected request");
  } };
}

test("選手とaccountsを単一トランザクションで更新し、表示原本・他選手は書き換えない", async () => {
  const { calls, fetcher } = mock();
  const result = await updatePlayerAuthentication(admin, master, "token", "test", input, fetcher);
  assert.equal(result.changed, true);
  const allWrites = calls.at(-1).body.writes;
  const writes = allWrites.filter(write => !!write.update);
  assert.deepEqual(writes.map(write => write.update.name), [root + "/players/0001", root + "/accounts/uid"]);
  assert.equal(writes[0].update.fields["is-login-enabled"].booleanValue, false);
  assert.equal(writes[1].update.fields.enabled.booleanValue, false);
  assert.equal(writes[1].update.fields["player-id"].stringValue, "0001");
  assert.equal(JSON.stringify(writes).includes("player-name"), false);
  assert.ok(writes.every(write => write.currentDocument.updateTime === version && !!write.updateMask.fieldPaths.length));
  assert.deepEqual(allWrites.filter(write => !!write.verify).map(write => write.verify),
    [root + "/control-users/owner", root + "/system-config/player-auth-registry"]);
  assert.ok(allWrites.filter(write => !!write.verify).every(write => write.currentDocument.updateTime === version));
});

test("新規認証レコードは存在しない場合だけ作成し、初回設定前はaccountsを書かない", async () => {
  const { calls, fetcher } = mock({ rows: [] });
  const result = await updatePlayerAuthentication(admin, master, "token", "test",
    { "player-id": "0001", "login-id": "new", "is-login-enabled": true, "expected-auth": null }, fetcher);
  assert.equal(result.player["firebase-uid"], "");
  assert.equal(calls.length, 4);
  const allWrites = calls.at(-1).body.writes;
  const writes = allWrites.filter(write => !!write.update);
  assert.equal(writes.length, 2);
  assert.equal(writes[1].update.name, root + "/system-config/player-auth-registry");
  assert.deepEqual(writes[1].update.fields["player-ids"].arrayValue.values, [{ stringValue: "0001" }]);
  assert.equal(writes[0].currentDocument.exists, false);
  assert.deepEqual(writes[1].currentDocument, { updateTime: version });
  assert.deepEqual(allWrites.filter(write => !!write.verify), [{verify: root + "/control-users/owner", currentDocument:{updateTime:version}}]);
});

test("担当外共有グループや旧公開トークンの存在では書き込まず中断する", async () => {
  for (const rows of [[record, { ...record, "management-id": "0002", "created-by-uid": "other" }],
    [{ ...record, "publication-draft-token": "old" }]]) {
    const { calls, fetcher } = mock({ rows });
    await assert.rejects(() => updatePlayerAuthentication(admin, master, "token", "test", input, fetcher));
    assert.ok(!calls.some(call => call.path.endsWith(":commit")));
    assert.ok(!calls.some(call => call.path.endsWith(":commit")));
  }
});

test("確定直前の公開予約検証に失敗した場合はcommitせず中断する", async () => {
  const { calls, fetcher } = mock();
  await assert.rejects(() => updatePlayerAuthentication(admin, master, "token", "test", input, fetcher,
    async () => { throw new Error("予約失効"); }), /予約失効/);
  assert.ok(!calls.some(call => call.path.endsWith(":commit")));
  assert.ok(!calls.some(call => call.path.endsWith(":commit")));
});

test("更新競合・応答喪失時は確定を自動再送しない", async () => {
  for (const options of [{ failCommit: true }, { throwCommit: true }, { stalePrecondition: true }]) {
    const { calls, fetcher } = mock(options);
    await assert.rejects(() => updatePlayerAuthentication(admin, master, "token", "test", input, fetcher), /再読み込み/);
    assert.equal(calls.filter(call => call.path.endsWith(":commit")).length, 1);
    assert.ok(calls.at(-1).path.endsWith(":commit"));
  }
});

test("登録済み原本の欠落・未登録原本・権限取消し・降格を検出して書き込まない", async () => {
  for (const options of [{ rows: [], registryIds: ["0001"] }, { registryIds: [] },
    { enabled: false }, { currentRole: "super-admin" }]) {
    const { calls, fetcher } = mock(options);
    await assert.rejects(() => updatePlayerAuthentication(admin, master, "token", "test", input, fetcher));
    assert.ok(!calls.some(call => call.path.endsWith(":commit")));
    assert.ok(!calls.some(call => call.path.endsWith(":commit")));
  }
});

test("更新しない共有選手・他選手・アカウントもverifyで競合を検出する", async () => {
  const rows = [record, {...record, "management-id":"0002"}, {...record, "management-id":"0003", "login-id":"different", "firebase-uid":"uid-other"}];
  const {calls,fetcher} = mock({rows});
  await updatePlayerAuthentication(admin,master,"token","test",input,fetcher);
  const ops=calls.at(-1).body.writes;
  assert.deepEqual(ops.filter(w=>!!w.update).map(w=>w.update.name),[root+"/players/0001"]);
  const verified=ops.filter(w=>!!w.verify).map(w=>w.verify);
  assert.deepEqual(verified,[root+"/control-users/owner",root+"/system-config/player-auth-registry",root+"/players/0002",root+"/players/0003",root+"/accounts/uid"]);
  assert.ok(ops.every(w=>w.currentDocument.updateTime===version));
});
test("読取り基準不正は確定しない", async()=>{
  for(const options of [{missingVersion:true}]){
    const {calls,fetcher}=mock(options);
    await assert.rejects(updatePlayerAuthentication(admin,master,"token","test",input,fetcher));
    assert.equal(calls.filter(c=>c.path.endsWith(":commit")).length,0);
    assert.equal(calls.filter(c=>c.path.endsWith(":beginTransaction")||c.path.endsWith(":rollback")).length,0);
  }
});
test("無変更ではverifyだけのcommitも送信しない", async()=>{
  const {calls,fetcher}=mock();
  const r=await updatePlayerAuthentication(admin,master,"token","test",{...input,"is-login-enabled":true},fetcher);
  assert.equal(r.changed,false);
  assert.equal(calls.filter(c=>c.path.endsWith(":commit")).length,0);
  assert.ok(!calls.some(call => call.path.endsWith(":commit")));
});
