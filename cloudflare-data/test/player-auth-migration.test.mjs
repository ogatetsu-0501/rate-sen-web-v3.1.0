import test from "node:test";
import assert from "node:assert/strict";
import { planPlayerAuthMigration } from "../migration/player-auth-migration.mjs";
import { loadMigrationAuthUsers, parsePlayerAuthMigrationArgs, loadVerifiedStaticPlayers } from "../player-auth-migration-cli.mjs";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { prepareStaticCatalog } from "../storage/static-data-catalog.mjs";
import { sealAdminAsset } from "../admin/static-admin-crypto.mjs";
import { buildStaticPlayerMaster, toStaticDisplayPlayer } from "../players/static-player-master.mjs";
import { publicPlayerName } from "../../packages/shared/src/public-player-name.mjs";

const date = "2026-11-01T00:00:00Z";
function player(id, loginId = "shared", uid = "uid", enabled = true) {
  return { id, data: { "management-id": id, "created-by-uid": "owner", "player-name": "非公開名" + id,
    "is-anonymous": true, "is-active": true, "is-rating-participant": true, "created-at": date, "updated-at": date,
    "login-id": loginId, "firebase-uid": uid, "is-login-enabled": enabled }, "update-time": "123:456" };
}
function source() {
  const players = [player("0001"), player("0002", "shared", "uid", false), player("0003", "pending", ""),
    player("0004", "", ""), player("0005", "shared", "")];
  return { revision: 7, players, staticPlayers: players.map(row => structuredClone(row.data)),
    accounts: [{ id: "uid", data: { "player-id": "0002", enabled: true, "updated-at": date }, "update-time": "123:456" }],
    authUsers: [{ uid: "uid", email: "shared@rate-sen.invalid", disabled: false }] };
}

test("表示属性を除去し、認証値・共有ID・無効状態・代表選手を変更しない", async () => {
  const input = source();
  const copy = structuredClone(input);
  const { records, report } = await planPlayerAuthMigration(input);
  assert.deepEqual(input, copy);
  assert.equal(records.length, 5);
  assert.deepEqual(records[0], { "management-id": "0001", "created-by-uid": "owner",
    "login-id": "shared", "firebase-uid": "uid", "is-login-enabled": true, "updated-at": date });
  assert.equal(records[1]["is-login-enabled"], false);
  assert.equal(records[4]["firebase-uid"], "");
  assert.equal(report["account-count"], 1);
  assert.equal(report["issued-player-count"], 2);
  assert.equal(report["pending-player-count"], 2);
  assert.equal(report["unregistered-player-count"], 1);
  assert.equal(report["shared-login-count"], 1);
  assert.ok(!JSON.stringify(report).includes("非公開名"));
  assert.ok(!JSON.stringify(report).includes("shared@"));
});

test("静的マスターの古い認証属性は無視し、実際のUIDを維持する", async () => {
  const input = source();
  input.staticPlayers[0]["firebase-uid"] = "stale";
  input.staticPlayers[0]["updated-at"] = "2025-01-01T00:00:00Z";
  assert.equal((await planPlayerAuthMigration(input)).records[0]["firebase-uid"], "uid");
});

test("未公開選手・表示不一致・所有者不一致・未知フィールド・確定トークンを拒否する", async () => {
  for (const modify of [
    input => input.staticPlayers.pop(),
    input => { input.staticPlayers[0]["player-name"] = "別名"; },
    input => { input.staticPlayers[0]["created-by-uid"] = "other"; },
    input => { input.players[0].data.secret = "unknown"; },
    input => { input.players[0].data["publication-draft-token"] = "draft"; },
    input => { delete input.players[0].data["login-id"]; },
    input => { input.players[0].data["is-login-enabled"] = null; },
    input => { input.players[0].data["is-login-enabled"] = "true"; },
    input => { input.players[0].data["user-id"] = "other"; },
  ]) {
    const input = source();
    modify(input);
    await assert.rejects(() => planPlayerAuthMigration(input));
  }
});

// 旧形式の欠損は原本を変更せず補完し、曖昧な状態と認証矛盾は拒否します。
test("有効選手のログイン有効設定の欠損だけを補完する", async () => {
  const input = source();
  const original = await planPlayerAuthMigration(input);
  delete input.players[0].data["is-login-enabled"];
  const before = structuredClone(input);
  const result = await planPlayerAuthMigration(input);
  assert.deepEqual(input, before);
  assert.deepEqual(result.records, original.records);
  assert.notEqual(result.report["source-digest"], original.report["source-digest"]);
  assert.equal(result.report["target-digest"], original.report["target-digest"]);
  assert.equal(result.records[1]["is-login-enabled"], false);

  // 補完後もアカウントとAuthの整合性を必ず照合します。
  input.accounts[0].data.enabled = false;
  await assert.rejects(() => planPlayerAuthMigration(input), /代表選手または有効状態/);
  input.accounts[0].data.enabled = true;
  input.authUsers[0].disabled = true;
  await assert.rejects(() => planPlayerAuthMigration(input), /Firebase AuthのUID/);
});

test("有効状態が明示されていない選手のログイン設定欠損は拒否する", async () => {
  for (const active of [false, undefined, null, "true"]) {
    const input = source();
    delete input.players[0].data["is-login-enabled"];
    if (active === undefined) delete input.players[0].data["is-active"];
    else input.players[0].data["is-active"] = active;
    await assert.rejects(() => planPlayerAuthMigration(input), /ログイン設定に旧形式または欠損/);
  }
});

test("アカウントの欠落・代表選手不一致・UID/メール/有効状態不一致は停止する", async () => {
  for (const modify of [
    input => { input.accounts = []; },
    input => { input.accounts[0].data["player-id"] = "0003"; },
    input => { input.accounts[0].data.enabled = false; },
    input => { input.authUsers = []; },
    input => { input.authUsers[0].email = "other@rate-sen.invalid"; },
    input => { input.authUsers[0].disabled = true; },
    input => { input.players[1].data["firebase-uid"] = "other"; },
  ]) {
    const input = source();
    modify(input);
    await assert.rejects(() => planPlayerAuthMigration(input));
  }
});

test("初回設定中断で残ったAuthを再発行・自動紐付けせず件数だけ報告する", async () => {
  const input = source();
  input.authUsers.push({ uid: "pending-uid", email: "pending@rate-sen.invalid", disabled: false });
  const { report, records } = await planPlayerAuthMigration(input);
  assert.equal(report["unlinked-auth-account-count"], 1);
  assert.equal(records[2]["firebase-uid"], "");
});

test("順序を変更しても照合値は一致し、更新時刻が変われば元データの変更を検出する", async () => {
  const input = source();
  const original = await planPlayerAuthMigration(input);
  input.players.reverse();
  input.staticPlayers.reverse();
  assert.deepEqual((await planPlayerAuthMigration(input)).report, original.report);
  input.players[0]["update-time"] = "123:457";
  const changed = await planPlayerAuthMigration(input);
  assert.notEqual(changed.report["source-digest"], original.report["source-digest"]);
  assert.equal(changed.report["target-digest"], original.report["target-digest"]);
});

test("対象のAuthだけを最大100件ずつ取得し、重複UIDを統合する", async () => {
  const players = Array.from({ length: 102 }, (_, i) => player("p" + i, "login" + i, ""));
  players.push(player("shared-a"), player("shared-b"));
  const calls = [];
  const result = await loadMigrationAuthUsers({ async getUsers(ids) {
    calls.push(ids);
    return { users: [{ uid: "uid", email: "shared@rate-sen.invalid", disabled: false, passwordHash: "not-retained" }] };
  } }, players);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(ids => ids.length <= 100));
  assert.deepEqual(result, [{ uid: "uid", email: "shared@rate-sen.invalid", disabled: false }]);
  assert.equal(calls.flat().filter(id => id.uid === "uid").length, 1);
});

test("dry-run以外の引数は拒否する", () => {
  const args = ["backup", "7", "a".repeat(64), "keys", "account", "sdk"];
  assert.equal(parsePlayerAuthMigrationArgs(args).revision, 7);
  assert.throws(() => parsePlayerAuthMigrationArgs(args.concat("--apply")));
  assert.throws(() => parsePlayerAuthMigrationArgs(["backup", "0", ...args.slice(2)]));
});

test("暗号化選手原本・公開選手・計算属性を確定カタログと照合し、誤った版や改変を拒否する", async () => {
  const directory = await mkdtemp(join(tmpdir(), "beyrate-auth-test-"));
  try {
    const { staticPlayers } = source();
    const keys = { "active-key-id": "test", keys: { test: Buffer.alloc(32, 7).toString("base64") } };
    const adminPath = "/data/admin/players.json";
    const statePath = "/data/admin/publication-state.json";
    const publicPath = "/data/players.json";
    const attributes = staticPlayers.map(player => ({
      "management-id": player["management-id"], "created-at": player["created-at"],
      "is-rating-participant": player["is-rating-participant"],
    }));
    const publicData = { version: 1, players: staticPlayers.map(player => ({
      "player-id": player["management-id"], "public-name": publicPlayerName(player), "is-active": player["is-active"],
    })) };
    const changes = {
      [adminPath]: await buildStaticPlayerMaster(publicData, attributes, staticPlayers, keys),
      [statePath]: await sealAdminAsset(statePath, { version: 1, "calculation-players": attributes }, keys),
      [publicPath]: JSON.stringify(publicData),
    };
    const prepared = await prepareStaticCatalog(undefined, undefined, 7, changes);
    const localFiles = { ...changes, "/data/catalog.json": JSON.stringify(prepared.catalog) };
    for (const [path, content] of Object.entries(localFiles)) {
      const target = join(directory, path.slice(1));
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    const adminKeysPath = join(directory, "keys.json");
    await writeFile(adminKeysPath, JSON.stringify(keys));
    const options = { staticDir: directory, adminKeysPath, revision: 7, digest: prepared["catalog-digest"] };
    const restored = await loadVerifiedStaticPlayers(options);
    assert.deepEqual(restored.map(toStaticDisplayPlayer), staticPlayers.map(toStaticDisplayPlayer));
    assert.ok(restored.every(player => !player["login-id"] && !player["firebase-uid"]));
    const migration = source();
    migration.staticPlayers = restored;
    assert.equal((await planPlayerAuthMigration(migration)).records[0]["firebase-uid"], "uid");
    await assert.rejects(() => loadVerifiedStaticPlayers({ ...options, revision: 8 }), /不正/);
    await assert.rejects(() => loadVerifiedStaticPlayers({ ...options, digest: "0".repeat(64) }), /一致/);

    // 正しいカタログでも、ファイル1件が変更されていれば読み取りを拒否します。
    await writeFile(join(directory, publicPath.slice(1)), JSON.stringify(publicData) + "\n");
    await assert.rejects(() => loadVerifiedStaticPlayers(options), /一致/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
