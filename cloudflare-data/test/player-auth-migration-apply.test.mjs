import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planPlayerAuthMigration } from "../migration/player-auth-migration.mjs";
import { applyPlayerAuthMigration, MIGRATION_CONFIRMATION } from "../migration/player-auth-migration-apply.mjs";
import { saveMigrationBackup, decryptMigrationBackup, readBackupKey } from "../migration/player-auth-migration-backup.mjs";
import { parseApplyArguments } from "../player-auth-migration-apply-cli.mjs";

const date = "2026-11-01T00:00:00Z";
async function setup(hasLegacyMissingLoginEnabled = false) {
  const data = { "management-id": "0001", "player-name": "匿名者の元の名前", "created-by-uid": "owner",
    "login-id": "example", "firebase-uid": "uid", "is-login-enabled": true, "is-active": true,
    "is-anonymous": true, "is-rating-participant": true, "created-at": date, "updated-at": date };
  const source = { players: [{ id: "0001", data, "update-time": "1:2" }],
    accounts: [{ id: "uid", data: { "player-id": "0001", enabled: true, "updated-at": date }, "update-time": "2:3" }], mode: null };
  // 旧形式を再現する場合も、確定表示原本は変更しません。
  const staticPlayers = [structuredClone(data)];
  if (hasLegacyMissingLoginEnabled) delete data["is-login-enabled"];
  const authUsers = [{ uid: "uid", email: "example@rate-sen.invalid", disabled: false }];
  const { report } = await planPlayerAuthMigration({ ...source, staticPlayers, authUsers, revision: 7 });
  const options = { staticPlayers, revision: 7, writerUid: "writer", confirmation: MIGRATION_CONFIRMATION,
    sourceDigest: report["source-digest"], targetDigest: report["target-digest"], catalogDigest: "a".repeat(64) };
  const state = { current: structuredClone(source), calls: [], backup: null };
  const operations = {
    async read() { state.calls.push("read"); return structuredClone(state.current); },
    async loadAuthUsers() { state.calls.push("auth"); return structuredClone(authUsers); },
    async backup(original) { state.calls.push("backup"); state.backup = structuredClone(original); },
    async commit(prepare) {
      state.calls.push("commit");
      const { records, mode, registry } = await prepare(state.current);
      state.current = { players: records.map(record => ({ id: record["management-id"], data: record })),
        accounts: state.current.accounts, mode, registry };
    },
  };
  return { source, state, options, operations };
}

test("暗号化バックアップは上書きせず、正しい鍵で全原本を復元できる", async () => {
  const dir = await mkdtemp(join(tmpdir(), "auth-backup-"));
  try {
    const path = join(dir, "backup.json");
    const key = readBackupKey(Buffer.alloc(32, 8).toString("base64"));
    const value = { "player-name": "匿名者の元の名前", "firebase-uid": "private-uid" };
    await saveMigrationBackup(path, key, value);
    const text = await readFile(path, "utf8");
    assert.ok(!text.includes(value["player-name"]));
    assert.ok(!text.includes(value["firebase-uid"]));
    assert.deepEqual(decryptMigrationBackup(text, key), value);
    assert.throws(() => decryptMigrationBackup(text, Buffer.alloc(32, 9)));
    const changed = JSON.parse(text);
    changed.tag = Buffer.alloc(16).toString("base64");
    assert.throws(() => decryptMigrationBackup(JSON.stringify(changed), key));
    await assert.rejects(() => saveMigrationBackup(path, key, value), { code: "EEXIST" });
    assert.throws(() => readBackupKey("bad"));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("バックアップ完了後にだけ置換し、照合後も認証更新を停止する", async () => {
  const { source, state, options, operations } = await setup();
  const result = await applyPlayerAuthMigration(options, operations);
  assert.deepEqual(state.calls, ["read", "auth", "backup", "auth", "commit", "read", "auth"]);
  assert.deepEqual(state.backup.source.players, source.players);
  assert.deepEqual(state.current.accounts, source.accounts);
  assert.equal(state.current.mode.phase, "migration-pending");
  assert.deepEqual(state.current.registry, { "player-ids": ["0001"], "last-added-id": "" });
  assert.equal(Object.hasOwn(state.current.players[0].data, "player-name"), false);
  assert.equal(state.current.players[0].data["firebase-uid"], "uid");
  assert.equal(result.status, "verified-pending-activation");
});

// 実移行では欠損を含む旧原本を退避し、変換先だけに明示値を保存します。
test("旧形式の欠損を含む原本を退避し、認証専用レコードだけ補完する", async () => {
  const { source, state, options, operations } = await setup(true);
  const result = await applyPlayerAuthMigration(options, operations);
  assert.deepEqual(state.backup.source.players, source.players);
  assert.ok(!Object.hasOwn(state.backup.source.players[0].data, "is-login-enabled"));
  assert.equal(state.current.players[0].data["is-login-enabled"], true);
  assert.deepEqual(state.current.accounts, source.accounts);
  assert.equal(result.status, "verified-pending-activation");
});

test("照合値不一致・バックアップ失敗では書込みを開始しない", async () => {
  const { state, options, operations } = await setup();
  await assert.rejects(() => applyPlayerAuthMigration({ ...options, sourceDigest: "b".repeat(64) }, operations));
  assert.ok(!state.calls.includes("backup"));
  operations.backup = async () => { throw new Error("backup failed"); };
  await assert.rejects(() => applyPlayerAuthMigration(options, operations), /backup failed/);
  assert.ok(!state.calls.includes("commit"));
});

test("バックアップ後の原本変更はトランザクション内で検出し、置換しない", async () => {
  const { state, options, operations } = await setup();
  const backup = operations.backup;
  operations.backup = async original => {
    await backup(original);
    state.current.players[0]["update-time"] = "9:9";
  };
  await assert.rejects(() => applyPlayerAuthMigration(options, operations), /変更/);
  assert.equal(state.current.mode, null);
  assert.ok(Object.hasOwn(state.current.players[0].data, "player-name"));
});

test("確定後の照合不一致は自動復旧や再確定をせず、切替中の状態を維持する", async () => {
  const { state, options, operations } = await setup();
  const commit = operations.commit;
  operations.commit = async prepare => {
    await commit(prepare);
    state.current.players[0].data["login-id"] = "unexpected";
  };
  await assert.rejects(() => applyPlayerAuthMigration(options, operations), /一致/);
  assert.equal(state.current.mode.phase, "migration-pending");
  assert.equal(state.calls.filter(call => call === "commit").length, 1);
  await assert.rejects(() => applyPlayerAuthMigration(options, operations), /既に存在/);
});

test("明示確認・照合値・バックアップ先のない実行を拒否する", () => {
  const args = ["static", "7", "a".repeat(64), "keys", "account", "sdk",
    "b".repeat(64), "c".repeat(64), "writer", "backup", "backup-key", MIGRATION_CONFIRMATION];
  assert.equal(parseApplyArguments(args).writerUid, "writer");
  assert.throws(() => parseApplyArguments(args.slice(0, -1)));
  assert.throws(() => parseApplyArguments(args.map((value, i) => i === 6 ? "bad" : value)));
});
