import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareOfficialStaticMigration } from "../official-static-migration.mjs";
import { openAdminAsset } from "../static-admin-crypto.mjs";
import { buildInitialMigrationInput } from "../initial-migration.mjs";
import { buildPreviewPublicCatalog } from "../build-public-files.mjs";

// 実データや秘密鍵を使わず、通常の公開形式への変換を検証します。
function fixture() {
  const date = "2026-11-24";
  const created = "2026-11-24T10:00:00Z";
  const state = { rating: 1512.123456789, deviation: 120, volatility: 0.06, "absence-count": 0 };
  const tournament = {
    "tournament-name": "移行テスト", "held-on": date, revision: 3,
    "created-at": created, "updated-at": created, "finalized-at": created,
    "owner-uid": "test-owner", "participant-ids": ["0001", "0002"],
    matches: [{ "match-id": "m1", "player-1-id": "0001", "player-2-id": "0002", round: "決勝", "match-order": 1 }],
    ratings: [{ "player-id": "0001", rating: 1512.1, "rating-change": 12.1 }],
  };
  return {
    index: { version: 1, tournaments: [{ "tournament-id": "t1", "held-on": date, month: "2026-11" }] },
    months: { "2026-11": { tournaments: { t1: tournament } } },
    privateMonths: { "2026-11": { tournaments: { t1: {
      results: { m1: [4, 2] }, "bey-entries": {}, "rating-changes-by-match": { m1: { "0001": 12.1 } },
    } } } },
    ratingState: { version: 1, "last-tournament-id": "t1", players: { "0001": state, "0002": state } },
    statistics: { tournaments: [], months: [], cumulative: {} },
    masters: {
      players: { players: ["0001", "0002"].map(id => ({ "player-id": id, "public-name": id, "is-active": true })) },
      parts: { parts: [] }, notices: { notices: [] },
      "calculation-players": ["0001", "0002"].map(id => ({ "management-id": id, "created-at": created })),
      "rating-participant-ids": ["0001", "0002"],
    },
    history: { version: 1, resets: [], checkpoints: [{
      "event-key": JSON.stringify(["tournament", "t1", 3, date, created]),
      players: Object.fromEntries(["0001", "0002"].map(id => [id, { ...state, "last-participated-on": date }])),
    }] },
  };
}

test("initial migration preserves confirmed values and builds normal public assets", async () => {
  const source = fixture();
  const original = structuredClone(source);
  const input = buildInitialMigrationInput(source);
  assert.deepEqual(source, original);
  assert.equal(input["expected-revision"], 0);
  assert.deepEqual(input["rating-replay-history"], source.history);
  const snapshot = input.snapshots[0];
  assert.equal(snapshot.matches[0]["player-1-score"], 4);
  assert.deepEqual(snapshot["rating-changes-by-match"], { m1: { "0001": 12.1 } });
  assert.deepEqual(snapshot["rating-state"].players, source.history.checkpoints[0].players);
  // 通常の公開生成処理で暗号化し、管理情報が公開部分に出ないことを確認します。
  const key = Buffer.alloc(32, 7).toString("base64");
  const files = await buildPreviewPublicCatalog(input.snapshots, { "active-key-id": "test", keys: { test: key } }, input.masters, {
    revision: 1, "generated-at": "2026-11-25T00:00:00Z", "rating-state": snapshot["rating-state"], statistics: snapshot.statistics,
  });
  const asset = JSON.parse(files["/data/tournaments/2026-11/t1.json"]);
  assert.deepEqual(asset["public-data"].ratings, source.months["2026-11"].tournaments.t1.ratings);
  assert.equal(Object.hasOwn(asset["public-data"], "owner-uid"), false);
  const encrypted = asset["private-data"];
  const cryptoKey = await crypto.subtle.importKey("raw", Buffer.from(key, "base64"), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Buffer.from(encrypted.iv, "base64") }, cryptoKey, Buffer.from(encrypted.ciphertext, "base64"));
  const decoded = JSON.parse(new TextDecoder().decode(plain));
  assert.deepEqual(decoded.results, { m1: [4, 2] });
  assert.deepEqual(decoded["rating-changes-by-match"], snapshot["rating-changes-by-match"]);
  assert.equal(decoded["owner-uid"], "test-owner");
});

test("initial migration rejects changed calculation state", () => {
  const source = fixture();
  source.history.checkpoints[0].players["0001"].rating += 1;
  assert.throws(() => buildInitialMigrationInput(source), /最新レート/);
});

test("initial migration rejects incorrect participation dates", () => {
  const source = fixture();
  source.history.checkpoints[0].players["0001"]["last-participated-on"] = "2026-11-23";
  assert.throws(() => buildInitialMigrationInput(source), /最終参加日/);
});

test("initial migration rejects unindexed tournament and missing match result", () => {
  const extra = fixture();
  extra.months["2026-11"].tournaments.t2 = extra.months["2026-11"].tournaments.t1;
  assert.throws(() => buildInitialMigrationInput(extra), /件数/);
  const missing = fixture();
  delete missing.privateMonths["2026-11"].tournaments.t1.results.m1;
  assert.throws(() => buildInitialMigrationInput(missing), /件数/);
});

test("正式Firebase版から直接revision 1を生成し、公開レートと匿名原本を保持する", async () => {
  const source = fixture();
  source.masters.players.players[0]["public-name"] = "ユーザー001";
  const input = buildInitialMigrationInput(source);
  const snapshot = input.snapshots[0];
  const publicKeys = { "active-key-id": "general", keys: { general: Buffer.alloc(32, 7).toString("base64") } };
  const adminKeys = { "active-key-id": "admin", keys: { admin: Buffer.alloc(32, 8).toString("base64") } };
  const files = await buildPreviewPublicCatalog(input.snapshots, publicKeys, input.masters, {
    revision: 1, "generated-at": snapshot.tournament["created-at"], "rating-state": snapshot["rating-state"], statistics: snapshot.statistics,
  });
  const players = input.masters["calculation-players"].map((player, i) => ({
    ...player, "player-name": i ? "0002" : "非公開の選手名", "is-anonymous": !i, "is-active": true, "is-rating-participant": true,
    "login-id": "", "firebase-uid": "", "is-login-enabled": true, "updated-at": player["created-at"],
  }));
  const battles = { batches: [], counts: { firestore: 0 }, "event-count": 0, "archive-present": {}, "unindexed-count": 0 };
  const { prepared, report } = await prepareOfficialStaticMigration({ input, files }, players, battles, publicKeys, adminKeys);
  const read = async path => Buffer.from(await prepared.get(prepared.manifest[path].hash), "base64").toString("utf8");
  assert.equal(report.revision, 1);
  assert.equal(report["match-count"], 1);
  assert.deepEqual(JSON.parse(await read("/data/rating-state.json")), snapshot["rating-state"]);
  assert.deepEqual(JSON.parse(await read("/data/statistics.json")), source.statistics);
  const original = await openAdminAsset("/data/admin/players.json", await read("/data/admin/players.json"), adminKeys);
  assert.equal(original.players[0]["player-name"], "非公開の選手名");
  assert.ok(!Object.hasOwn(original.players[0], "login-id"));
  assert.ok(!(await read("/data/players.json")).includes("非公開の選手名"));
  const tournamentPath = "/data/tournaments/2026-11/t1.json";
  assert.deepEqual(JSON.parse(await read(tournamentPath))["public-data"], JSON.parse(files[tournamentPath])["public-data"]);
  await assert.rejects(() => prepareOfficialStaticMigration({ input, files }, players, battles, publicKeys, publicKeys), /分離/);
  await assert.rejects(() => prepareOfficialStaticMigration({ input, files }, players.slice(1), battles, publicKeys, adminKeys), /一致/);
});
