import test from "node:test";
import assert from "node:assert/strict";
import { updatePlayerAuthentication } from "../auth/player-auth-transaction.mjs";

const root = "projects/test/databases/(default)/documents";
const admin = { uid: "owner", role: "admin" };
const master = { "management-id": "0001", "created-by-uid": "owner", "player-name": "非公開名" };
const record = { "management-id": "0001", "created-by-uid": "owner", "login-id": "shared", "firebase-uid": "uid",
  "is-login-enabled": true, "updated-at": "2026-11-01T00:00:00Z" };
const input = { "player-id": "0001", "login-id": "shared", "is-login-enabled": false,
  "expected-auth": { "login-id": "shared", "firebase-uid": "uid", "is-login-enabled": true } };
const fields = value => Object.fromEntries(Object.entries(value).map(([key, entry]) =>
  [key, typeof entry === "boolean" ? { booleanValue: entry } : { stringValue: entry }]));

function mock({ rows = [record], failCommit = false, throwCommit = false, account = { "player-id": "0001", enabled: true },
  registryIds = rows.map(row => row["management-id"]), currentRole = "admin", enabled = true } = {}) {
  const calls = [];
  return { calls, async fetcher(url, options) {
    assert.equal(options.headers.authorization, "Bearer token");
    assert.equal(options.redirect, "error");
    const body = options.body ? JSON.parse(options.body) : undefined;
    const path = new URL(url).pathname;
    calls.push({ path, body });
    if (path.endsWith(":beginTransaction")) return Response.json({ transaction: "transaction" });
    if (path.endsWith("/control-users/owner")) {
      assert.equal(new URL(url).searchParams.get("transaction"), "transaction");
      return Response.json({ name: root + "/control-users/owner", fields: fields({ enabled, role: currentRole }) });
    }
    if (path.endsWith("/system-config/player-auth-registry")) {
      assert.equal(new URL(url).searchParams.get("transaction"), "transaction");
      return Response.json({ name: root + "/system-config/player-auth-registry", fields: {
        "player-ids": { arrayValue: { values: registryIds.map(id => ({ stringValue: id })) } },
        "last-added-id": { stringValue: "" },
      } });
    }
    if (path.endsWith(":runQuery")) {
      assert.equal(body.transaction, "transaction");
      assert.equal(JSON.stringify(body.structuredQuery.select).includes("player-name"), false);
      return Response.json(rows.map(row => ({ document: { name: root + "/players/" + row["management-id"], fields: fields(row) } })));
    }
    if (path.endsWith("/accounts/uid")) {
      assert.equal(new URL(url).searchParams.get("transaction"), "transaction");
      return Response.json({ name: root + "/accounts/uid", fields: fields(account) });
    }
    if (path.endsWith(":commit")) {
      assert.equal(body.transaction, "transaction");
      if (throwCommit) throw new Error("network");
      return new Response(null, { status: failCommit ? 409 : 200 });
    }
    if (path.endsWith(":rollback")) return Response.json({});
    assert.fail("Unexpected request");
  } };
}

test("選手とaccountsを単一トランザクションで更新し、表示原本・他選手は書き換えない", async () => {
  const { calls, fetcher } = mock();
  const result = await updatePlayerAuthentication(admin, master, "token", "test", input, fetcher);
  assert.equal(result.changed, true);
  const writes = calls.at(-1).body.writes;
  assert.deepEqual(writes.map(write => write.update.name), [root + "/players/0001", root + "/accounts/uid"]);
  assert.equal(writes[0].update.fields["is-login-enabled"].booleanValue, false);
  assert.equal(writes[1].update.fields.enabled.booleanValue, false);
  assert.equal(writes[1].update.fields["player-id"].stringValue, "0001");
  assert.equal(JSON.stringify(writes).includes("player-name"), false);
  assert.ok(writes.every(write => write.currentDocument.exists && !!write.updateMask.fieldPaths.length));
});

test("新規認証レコードは存在しない場合だけ作成し、初回設定前はaccountsを書かない", async () => {
  const { calls, fetcher } = mock({ rows: [] });
  const result = await updatePlayerAuthentication(admin, master, "token", "test",
    { "player-id": "0001", "login-id": "new", "is-login-enabled": true, "expected-auth": null }, fetcher);
  assert.equal(result.player["firebase-uid"], "");
  assert.equal(calls.length, 5);
  const writes = calls.at(-1).body.writes;
  assert.equal(writes.length, 2);
  assert.equal(writes[1].update.name, root + "/system-config/player-auth-registry");
  assert.deepEqual(writes[1].update.fields["player-ids"].arrayValue.values, [{ stringValue: "0001" }]);
  assert.equal(writes[0].currentDocument.exists, false);
});

test("担当外共有グループや旧公開トークンの存在では書き込まずロールバックする", async () => {
  for (const rows of [[record, { ...record, "management-id": "0002", "created-by-uid": "other" }],
    [{ ...record, "publication-draft-token": "old" }]]) {
    const { calls, fetcher } = mock({ rows });
    await assert.rejects(() => updatePlayerAuthentication(admin, master, "token", "test", input, fetcher));
    assert.ok(calls.at(-1).path.endsWith(":rollback"));
    assert.ok(!calls.some(call => call.path.endsWith(":commit")));
  }
});

test("確定直前の公開予約検証に失敗した場合はcommitせずrollbackする", async () => {
  const { calls, fetcher } = mock();
  await assert.rejects(() => updatePlayerAuthentication(admin, master, "token", "test", input, fetcher,
    async () => { throw new Error("予約失効"); }), /予約失効/);
  assert.ok(calls.at(-1).path.endsWith(":rollback"));
  assert.ok(!calls.some(call => call.path.endsWith(":commit")));
});

test("更新競合・応答喪失時は確定を自動再送しない", async () => {
  for (const options of [{ failCommit: true }, { throwCommit: true }]) {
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
    assert.ok(calls.at(-1).path.endsWith(":rollback"));
    assert.ok(!calls.some(call => call.path.endsWith(":commit")));
  }
});
