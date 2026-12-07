import test from "node:test";
import assert from "node:assert/strict";
import { planPlayerAuthChange, planLinkedAccountChange } from "../auth/player-auth-change.mjs";

const date = "2026-11-01T00:00:00Z";
const admin = { uid: "owner", role: "admin" };
const superAdmin = { uid: "super", role: "super-admin" };
const record = (id, loginId = "shared", uid = "uid", enabled = true, owner = "owner") => ({
  "management-id": id, "created-by-uid": owner, "login-id": loginId, "firebase-uid": uid,
  "is-login-enabled": enabled, "updated-at": date,
});
const state = player => ({
  "login-id": player["login-id"], "firebase-uid": player["firebase-uid"], "is-login-enabled": player["is-login-enabled"],
});
const input = (id, current, loginId, enabled) => ({
  "player-id": id, "expected-auth": current ? state(current) : null, "login-id": loginId, "is-login-enabled": enabled,
});

test("確定選手のログインIDを発行し、初回パスワード設定までUIDを空にする", () => {
  const master = record("0001", "", "", true);
  const plan = planPlayerAuthChange(admin, master, [], input("0001", null, "new", true), date);
  assert.deepEqual(plan.player, record("0001", "new", "", true));
  assert.equal(plan["player-exists"], false);
  assert.equal(planLinkedAccountChange(plan, undefined, date), undefined);
});

test("共有グループの既存UIDを再利用し、他選手と代表選手IDは書き換えない", () => {
  const first = record("0002");
  const target = record("0001", "", "");
  const records = [first, target];
  const copy = structuredClone(records);
  const plan = planPlayerAuthChange(admin, target, records, input("0001", target, "shared", true), date);
  assert.deepEqual(plan.player, record("0001"));
  assert.deepEqual(records, copy);
  assert.equal(planLinkedAccountChange(plan, { "player-id": "0002", enabled: true }, date), undefined);
});

test("共有中に一人を無効化してもアカウントは有効、最後の一人で無効化する", () => {
  const first = record("0001");
  const second = record("0002");
  const account = { "player-id": "0002", enabled: true };
  const plan = planPlayerAuthChange(admin, first, [first, second], input("0001", first, "shared", false), date);
  assert.equal(planLinkedAccountChange(plan, account, date), undefined);
  const last = planPlayerAuthChange(admin, second, [plan.player, second], input("0002", second, "shared", false), date);
  assert.deepEqual(planLinkedAccountChange(last, account, date), { "player-id": "0002", enabled: false, "updated-at": date });
  const enabled = planPlayerAuthChange(admin, first, [plan.player, last.player], input("0001", plan.player, "shared", true), date);
  assert.deepEqual(planLinkedAccountChange(enabled, { "player-id": "0002", enabled: false }, date),
    { "player-id": "0002", enabled: true, "updated-at": date });
});

test("担当外選手・担当外共有グループの変更を拒否し、スーパー管理者だけ許可する", () => {
  const first = record("0001");
  const other = record("0002", "shared", "uid", true, "other");
  assert.throws(() => planPlayerAuthChange(admin, other, [first, other], input("0002", other, "shared", false), date), { status: 403 });
  assert.throws(() => planPlayerAuthChange(admin, first, [first, other], input("0001", first, "shared", false), date), { status: 403 });
  const plan = planPlayerAuthChange(superAdmin, first, [first, other], input("0001", first, "shared", false), date);
  assert.equal(plan.player["is-login-enabled"], false);
});

test("古い編集状態・発行済みID変更・所有者不一致・任意UID入力を拒否する", () => {
  const first = record("0001");
  assert.throws(() => planPlayerAuthChange(admin, first, [first], input("0001", null, "shared", true), date), { status: 409 });
  assert.throws(() => planPlayerAuthChange(admin, first, [first], input("0001", first, "new", true), date), { status: 409 });
  assert.throws(() => planPlayerAuthChange(superAdmin, first, [record("0001", "shared", "uid", true, "other")],
    input("0001", first, "shared", true), date), { status: 409 });
  assert.throws(() => planPlayerAuthChange(admin, first, [first],
    { ...input("0001", first, "shared", true), "firebase-uid": "other" }, date), { status: 400 });
});

test("既存アカウントの欠落・代表ID不一致・有効状態不一致では確定しない", () => {
  const first = record("0001");
  const plan = planPlayerAuthChange(admin, first, [first], input("0001", first, "shared", false), date);
  for (const account of [undefined, { "player-id": "missing", enabled: true }, { "player-id": "0001", enabled: false }]) {
    assert.throws(() => planLinkedAccountChange(plan, account, date), { status: 409 });
  }
});
