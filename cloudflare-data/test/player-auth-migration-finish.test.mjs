import test from "node:test";
import assert from "node:assert/strict";
import { planPlayerAuthMigration } from "../migration/player-auth-migration.mjs";
import { finishPlayerAuthMigration } from "../migration/player-auth-migration-finish.mjs";
import { parseFinishArguments } from "../player-auth-migration-finish-cli.mjs";

const confirmations = { verify: "VERIFY_PENDING_PLAYER_AUTH", activate: "ACTIVATE_VERIFIED_PLAYER_AUTH",
  rollback: "RESTORE_VERIFIED_LEGACY_PLAYERS" };
const date = "2026-11-01T00:00:00Z";

async function setup(action = "verify") {
  const data = { "management-id": "0001", "player-name": "非公開名", "is-anonymous": true,
    "is-active": true, "is-rating-participant": true, "created-at": date, "updated-at": date,
    "created-by-uid": "owner", "login-id": "login", "firebase-uid": "uid", "is-login-enabled": true };
  const source = { revision: 7, players: [{ id: "0001", data, "update-time": "1:2" }],
    accounts: [{ id: "uid", data: { "player-id": "0001", enabled: true, "updated-at": date }, "update-time": "2:3" }],
    authUsers: [{ uid: "uid", email: "login@rate-sen.invalid", disabled: false }], staticPlayers: [structuredClone(data)] };
  const { report, records } = await planPlayerAuthMigration(source);
  const mode = { phase: "migration-pending", "writer-uid": "writer", revision: 7,
    "catalog-digest": "a".repeat(64), "source-digest": report["source-digest"], "target-digest": report["target-digest"] };
  const backup = { version: 1, project: "beyrate-prod", source, mode };
  const options = { revision: 7, catalogDigest: mode["catalog-digest"], staticPlayers: structuredClone(source.staticPlayers),
    action, confirmation: confirmations[action] };
  const state = { current: { mode: structuredClone(mode), accounts: structuredClone(source.accounts),
    registry: { "player-ids": ["0001"], "last-added-id": "" },
    players: records.map(record => ({ id: record["management-id"], data: record, "update-time": "3:4" })) }, calls: [] };
  const operations = {
    async read() { state.calls.push("read"); return structuredClone(state.current); },
    async loadAuthUsers() { state.calls.push("auth"); return structuredClone(source.authUsers); },
    async assertWriter(uid) { state.calls.push("writer"); assert.equal(uid, "writer"); },
    async assertLivePending(mode) { state.calls.push("live"); assert.deepEqual(mode, backup.mode); },
    async commit(prepare) {
      state.calls.push("commit");
      const changes = await prepare(state.current);
      state.current.mode = changes.mode;
      if (!changes.mode) state.current.registry = null;
      if (changes.players.length) state.current.players = changes.players.map(row => ({ ...row, "update-time": "4:5" }));
    },
  };
  return { backup, options, state, operations };
}

test("結果照合だけを再実行でき、データを書き換えない", async () => {
  const { backup, options, state, operations } = await setup();
  const result = await finishPlayerAuthMigration(backup, options, operations);
  assert.equal(result.status, "verified-pending-activation");
  assert.deepEqual(state.calls, ["read", "auth"]);
});

test("認証原本と専用アカウントを照合してactiveへ変更し、選手やaccountsは変更しない", async () => {
  const { backup, options, state, operations } = await setup("activate");
  const previous = structuredClone(state.current);
  const result = await finishPlayerAuthMigration(backup, options, operations);
  assert.equal(result.status, "activated");
  assert.equal(state.current.mode.phase, "active");
  assert.deepEqual(state.current.players, previous.players);
  assert.deepEqual(state.current.accounts, previous.accounts);
  assert.deepEqual(state.calls, ["read", "auth", "writer", "live", "commit"]);
  await assert.rejects(() => finishPlayerAuthMigration(backup, options, operations), /切替状態/);
});

test("移行中の明示復旧は元の選手原本を戻し、切替文書を同時に削除する", async () => {
  const { backup, options, state, operations } = await setup("rollback");
  const result = await finishPlayerAuthMigration(backup, options, operations);
  assert.equal(result.status, "restored");
  assert.equal(state.current.mode, null);
  assert.deepEqual(state.current.players[0].data, backup.source.players[0].data);
  assert.deepEqual(state.current.accounts, backup.source.accounts);
});

test("運用再開後・認証値変更・accounts変更・Auth変更の巻き戻しを拒否する", async () => {
  for (const change of [
    fixture => { fixture.state.current.mode.phase = "active"; },
    fixture => { fixture.state.current.players[0].data["login-id"] = "new"; },
    fixture => { fixture.state.current.accounts[0].data.enabled = false; },
    fixture => { fixture.state.current.registry["player-ids"] = []; },
    fixture => { fixture.operations.loadAuthUsers = async () => []; },
  ]) {
    const fixture = await setup("rollback");
    change(fixture);
    await assert.rejects(() => finishPlayerAuthMigration(fixture.backup, fixture.options, fixture.operations));
    assert.ok(!fixture.state.calls.includes("commit"));
  }
});

test("バックアップ改変・版違い・専用アカウント無効では再開しない", async () => {
  for (const change of [
    fixture => { fixture.backup.source.players[0].data["player-name"] = "別名"; },
    fixture => { fixture.options.catalogDigest = "b".repeat(64); },
    fixture => { fixture.options.staticPlayers[0]["player-name"] = "別名"; },
    fixture => { fixture.operations.assertWriter = async () => { throw new Error("無効"); }; },
    fixture => { fixture.operations.assertLivePending = async () => { throw new Error("実配信未確認"); }; },
  ]) {
    const fixture = await setup("activate");
    change(fixture);
    await assert.rejects(() => finishPlayerAuthMigration(fixture.backup, fixture.options, fixture.operations));
    assert.ok(!fixture.state.calls.includes("commit"));
  }
});

test("トランザクション直前の変更を検出し、書込みを拒否する", async () => {
  const { backup, options, state, operations } = await setup("activate");
  const commit = operations.commit;
  operations.commit = prepare => {
    state.current.players[0].data["is-login-enabled"] = false;
    return commit(prepare);
  };
  await assert.rejects(() => finishPlayerAuthMigration(backup, options, operations), /一致/);
  assert.equal(state.current.mode.phase, "migration-pending");
});

test("操作ごとの明示確認文字列がなければ実行しない", () => {
  const base = ["static", "7", "a".repeat(64), "keys", "account", "sdk", "backup", "backup-key"];
  assert.equal(parseFinishArguments([...base, "verify", confirmations.verify]).action, "verify");
  assert.throws(() => parseFinishArguments([...base, "activate", confirmations.rollback]));
  assert.throws(() => parseFinishArguments([...base, "unknown", "anything"]));
});
