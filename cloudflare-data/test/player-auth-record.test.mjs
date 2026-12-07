import test from "node:test";
import assert from "node:assert/strict";
import { toPlayerAuthRecord, assertPlayerAuthGroups } from "../auth/player-auth-record.mjs";

const date = "2026-11-01T00:00:00Z";
function player(id, loginId, uid, enabled = true) {
  return {
    "management-id": id, "created-by-uid": "owner", "player-name": "非公開名",
    "login-id": loginId, "firebase-uid": uid, "is-login-enabled": enabled,
    "is-active": true, "is-anonymous": true, "is-rating-participant": true,
    "created-at": date, "updated-at": date,
  };
}

test("認証用レコードには表示情報・レート属性を含めない", () => {
  const source = player("0001", "shared", "uid");
  assert.deepEqual(toPlayerAuthRecord(source), {
    "management-id": "0001", "created-by-uid": "owner", "login-id": "shared",
    "firebase-uid": "uid", "is-login-enabled": true, "updated-at": date,
  });
  assert.equal(source["player-name"], "非公開名");
});

test("共有ログイン、未発行UID、無効選手、未設定選手を維持する", () => {
  const players = [
    player("0001", "shared", ""), player("0002", "shared", "uid"),
    player("0003", "shared", "uid", false), player("0004", "", ""),
    player("0005", "pending", ""), player("0006", "pending", ""),
  ];
  const original = structuredClone(players);
  assert.doesNotThrow(() => assertPlayerAuthGroups(players));
  assert.deepEqual(players, original);
});

test("同じログインIDの複数UIDと、同一UIDの異なるログインIDを拒否する", () => {
  assert.throws(() => assertPlayerAuthGroups([
    player("0001", "shared", "uid"), player("0002", "shared", ""), player("0003", "shared", "other", false),
  ]), /複数のFirebase UID/);
  assert.throws(() => assertPlayerAuthGroups([
    player("0001", "one", "uid"), player("0002", "two", "uid"),
  ]), /異なるログインID/);
});

test("完全一致検索できないログインIDと不正な紐付けを拒否する", () => {
  assert.throws(() => assertPlayerAuthGroups([
    player("0001", "Shared", ""), player("0002", "shared", ""),
  ]), /大文字・小文字/);
  assert.throws(() => assertPlayerAuthGroups([player("0001", " shared ", "")]), /形式/);
  assert.throws(() => assertPlayerAuthGroups([player("0001", "a@b", "")]), /形式/);
  assert.throws(() => assertPlayerAuthGroups([player("0001", "", "uid")]), /ログインIDがない/);
  assert.throws(() => assertPlayerAuthGroups([player("0001", "shared", "bad/uid")]), /形式/);
  assert.throws(() => assertPlayerAuthGroups([player("0001", "shared", "", "true")]), /型/);
});
