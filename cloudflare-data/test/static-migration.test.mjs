import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildTournamentAsset } from "../storage/build-public-files.mjs";
import { buildStaticMigrationChanges } from "../migration/static-migration-changes.mjs";
import { prepareR2StaticMigration } from "../legacy/static-migration.mjs";
import { readStaticAdminTournament } from "../admin/static-admin-read.mjs";
import { openAdminAsset } from "../admin/static-admin-crypto.mjs";
import { prepareStaticCatalog } from "../storage/static-data-catalog.mjs";
import { snapshotCatalogEntry } from "../tournaments/snapshot-catalog.mjs";
import { ratingHistoryEventKeys } from "../rating/rating-history-validation.mjs";
import { toTournamentSnapshot } from "../tournaments/validate.mjs";
import { collectInitialStagedSource } from "../initial-staged-backup-cli.mjs";

const fixture = JSON.parse(await readFile(new URL("../fixtures/sample-snapshot.json", import.meta.url), "utf8"));
const publicKeys = { "active-key-id": "general", keys: { general: Buffer.alloc(32, 1).toString("base64") } };
const adminKeys = { "active-key-id": "admin", keys: { admin: Buffer.alloc(32, 2).toString("base64") } };
const owner = { uid: "private-owner", role: "admin" };
const superAdmin = { uid: "super", role: "super-admin" };
const snapshotId = "00000000-0000-4000-8000-000000000001";
const currentKey = "preview/publications/current.json";
const candidateKey = "preview/publications/candidates/base.json";
const indexPath = "/data/tournaments/index.json";
const id = fixture.tournament["tournament-id"];
const adminPath = "/data/admin/tournaments/" + id + ".json";

async function setup() {
  const snapshot = structuredClone(fixture);
  Object.assign(snapshot.tournament, {
    "created-at": "2026-11-01T00:00:00Z", "created-by-uid": owner.uid, "owner-uid": owner.uid,
    "manager-uids": ["co-manager"], "grants-next-placement-rating-protection": true,
    "public-ratings": [{ "player-id": "0001", rating: 1510 }, { "player-id": "0002", rating: 1490 }],
  });
  const publicSnapshot = { ...snapshot, tournament: { ...snapshot.tournament,
    "public-ratings": [snapshot.tournament["public-ratings"][0]],
  } };
  const asset = await buildTournamentAsset(publicSnapshot, publicKeys);
  const players = { version: 1, players: [
    { "player-id": "0001", "public-name": "ユーザー001", "is-active": true },
    { "player-id": "0002", "public-name": "公開名", "is-active": true },
  ] };
  const history = { version: 1, resets: [], checkpoints: ratingHistoryEventKeys([snapshot], []).map(key => ({
    "event-key": key, players: snapshot["rating-state"].players,
  })) };
  const candidate = {
    revision: 7, "snapshot-ids": [snapshotId],
    "snapshot-catalog": [snapshotCatalogEntry(snapshotId, snapshot.tournament, snapshot.matches)],
    "rating-replay-history": history,
    "calculation-players": players.players.map(player => ({
      "management-id": player["player-id"], "created-at": "2026-11-01T00:00:00Z",
      "is-rating-participant": player["player-id"] === "0001",
    })),
    files: {
      "/data/players.json": JSON.stringify(players), "/data/parts.json": '{"parts":[]}', "/data/notices.json": '{"notices":[]}',
      "/data/rating-state.json": JSON.stringify({ version: 1, players: { "0001": snapshot["rating-state"].players["0001"] } }),
      "/data/statistics.json": JSON.stringify(snapshot.statistics),
      [asset.path]: JSON.stringify(asset.data),
      [indexPath]: JSON.stringify({ version: 2, "publish-revision": 7, tournaments: [
        { "tournament-id": id, "asset-path": asset.path, "held-on": snapshot.tournament["held-on"] },
      ] }),
    },
  };
  const objects = new Map([
    [currentKey, { revision: 7, status: "published", "candidate-key": candidateKey, "published-candidate-key": candidateKey, "published-revision": 7 }],
    [candidateKey, candidate], ["preview/snapshots/" + snapshotId + ".json", { snapshot }],
  ]);
  const bucket = {
    async get(key) {
      if (!objects.has(key)) return null;
      const text = JSON.stringify(objects.get(key));
      return { etag: text, async json() { return JSON.parse(text); }, async text() { return text; } };
    },
    async put() { assert.fail("dry-runで書き込んではいけない"); },
  };
  const master = players.players.map((entry, i) => ({
    "management-id": entry["player-id"], "created-by-uid": owner.uid,
    "player-name": i ? "公開名" : "匿名者の実名", "is-anonymous": !i,
    "login-id": "login-" + i, "firebase-uid": "uid-" + i,
    "is-active": true, "is-rating-participant": !i, "is-login-enabled": true,
    "created-at": "2026-11-01T00:00:00Z", "updated-at": "2026-11-01T00:00:00Z",
  }));
  return { snapshot, asset, candidate, bucket, objects, master, load: async () => snapshot };
}

async function decryptGeneral(asset) {
  const data = asset["private-data"];
  const key = await crypto.subtle.importKey("raw", Buffer.from(publicKeys.keys[data["key-id"]], "base64"), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Buffer.from(data.iv, "base64") }, key, Buffer.from(data.ciphertext, "base64"));
  return JSON.parse(new TextDecoder().decode(plain));
}

test("大会の一般公開データと計算結果を保持し、管理情報を管理鍵だけで復号できる", async () => {
  const { snapshot, candidate, asset, load } = await setup();
  const { changes } = await buildStaticMigrationChanges(candidate, load, publicKeys, adminKeys);
  const next = JSON.parse(changes[asset.path]);
  assert.deepEqual(next["public-data"], asset.data["public-data"]);
  for (const path of [indexPath, "/data/players.json", "/data/parts.json", "/data/notices.json", "/data/rating-state.json", "/data/statistics.json"]) {
    assert.equal(changes[path], candidate.files[path]);
  }
  const before = await decryptGeneral(asset.data);
  const after = await decryptGeneral(next);
  assert.equal(before["owner-uid"], owner.uid);
  for (const field of ["created-by-uid", "owner-uid", "manager-uids", "grants-next-placement-rating-protection"]) {
    assert.equal(Object.hasOwn(after, field), false);
    delete before[field];
  }
  assert.deepEqual(after, before);
  assert.deepEqual(await openAdminAsset(adminPath, changes[adminPath], adminKeys), toTournamentSnapshot(snapshot));
  await assert.rejects(() => openAdminAsset(adminPath, changes[adminPath], publicKeys));
  assert.deepEqual(await openAdminAsset("/data/admin/rating-history.json", changes["/data/admin/rating-history.json"], adminKeys), candidate["rating-replay-history"]);
  for (const text of Object.values(changes)) assert.equal(text.includes(owner.uid), false);
});

test("管理用原本は担当・共同管理者・スーパー管理者だけが読み取れる", async () => {
  const { candidate, load, snapshot } = await setup();
  const { changes } = await buildStaticMigrationChanges(candidate, load, publicKeys, adminKeys);
  const prepared = await prepareStaticCatalog(undefined, undefined, 7, changes);
  const assets = { async fetch(request) {
    const path = new URL(request.url).pathname;
    return Object.hasOwn(changes, path) ? new Response(changes[path]) : new Response(null, { status: 404 });
  } };
  for (const admin of [owner, { uid: "co-manager", role: "admin" }, superAdmin]) {
    assert.deepEqual(await readStaticAdminTournament(assets, prepared.catalog, admin, id, adminKeys), toTournamentSnapshot(snapshot));
  }
  await assert.rejects(() => readStaticAdminTournament(assets, prepared.catalog, { uid: "other", role: "admin" }, id, adminKeys), { status: 403 });
  await assert.rejects(() => readStaticAdminTournament(assets, prepared.catalog, { uid: owner.uid, role: "user" }, id, adminKeys), { status: 403 });
});

test("dry-runはR2を更新せず、元データと公開番号を維持する", async () => {
  const { bucket, objects, master } = await setup();
  const before = structuredClone(objects);
  const loadPlayers = async () => master;
  const loadBattles = async () => ({ batches: [], counts: { firestore: 0 }, "event-count": 0, "archive-present": {}, "unindexed-count": 0 });
  const result = await prepareR2StaticMigration(bucket, 7, publicKeys, adminKeys, loadPlayers, loadBattles);
  assert.equal(result["player-count"], 2);
  assert.equal(result["battle-count"], 0);
  assert.deepEqual(JSON.parse(result.changes["/data/battle-analysis/index.json"]), { version: 1, batches: [] });
  assert.equal(result.changes["/data/admin/players.json"].includes("匿名者の実名"), false);
  const displayMaster = await openAdminAsset("/data/admin/players.json", result.changes["/data/admin/players.json"], adminKeys);
  assert.equal(displayMaster.version, 2);
  assert.equal(displayMaster.players.length, master.length);
  for (const player of displayMaster.players) {
    for (const field of ["login-id", "firebase-uid", "is-login-enabled"]) assert.ok(!Object.hasOwn(player, field));
  }
  assert.equal(result["tournament-count"], 1);
  assert.equal(result.prepared.catalog.revision, 7);
  assert.deepEqual(objects, before);
  await assert.rejects(() => prepareR2StaticMigration(bucket, 6, publicKeys, adminKeys, loadPlayers, loadBattles), /単一公開版/);
  objects.get(currentKey).status = "staged";
  await assert.rejects(() => prepareR2StaticMigration(bucket, 7, publicKeys, adminKeys, loadPlayers, loadBattles), /単一公開版/);
});

test("公開JSON・レート履歴・公開選手の不一致を検出して停止する", async () => {
  const { asset, candidate, load } = await setup();
  const edited = structuredClone(candidate);
  const changed = JSON.parse(edited.files[asset.path]);
  changed["public-data"]["tournament-name"] = "不一致";
  edited.files[asset.path] = JSON.stringify(changed);
  await assert.rejects(() => buildStaticMigrationChanges(edited, load, publicKeys, adminKeys), /公開項目/);
  const missing = structuredClone(candidate);
  missing["rating-replay-history"].checkpoints = [];
  await assert.rejects(() => buildStaticMigrationChanges(missing, load, publicKeys, adminKeys), /レート履歴/);
  const leaked = structuredClone(candidate);
  const players = JSON.parse(leaked.files["/data/players.json"]);
  players.players[0]["player-name"] = "非公開の本名";
  leaked.files["/data/players.json"] = JSON.stringify(players);
  await assert.rejects(() => buildStaticMigrationChanges(leaked, load, publicKeys, adminKeys), /選手/);
});


test("移行元ハッシュは暗号化の乱数に依存せず、初回配信は公開番号だけを進める", async () => {
  const { bucket, master, candidate } = await setup();
  const loadPlayers = async () => master;
  const loadBattles = async () => ({ batches: [], counts: { firestore: 0 }, "event-count": 0, "archive-present": {}, "unindexed-count": 0 });
  const first = await prepareR2StaticMigration(bucket, 7, publicKeys, adminKeys, loadPlayers, loadBattles, { targetRevision: 8 });
  const second = await prepareR2StaticMigration(bucket, 7, publicKeys, adminKeys, loadPlayers, loadBattles, { targetRevision: 8 });
  assert.match(first["source-digest"], /^[a-f0-9]{64}$/);
  assert.equal(first["source-digest"], second["source-digest"]);
  assert.notEqual(first.prepared["catalog-digest"], second.prepared["catalog-digest"]);
  assert.equal(JSON.parse(first.changes[indexPath])["publish-revision"], 8);
  assert.equal(first.changes["/data/rating-state.json"], candidate.files["/data/rating-state.json"]);
  assert.equal(first.changes["/data/statistics.json"], candidate.files["/data/statistics.json"]);
  await first.verifySource();
  master[0]["player-name"] = "変更後の本名";
  await assert.rejects(() => first.verifySource(), /変更/);
  const changed = await prepareR2StaticMigration(bucket, 7, publicKeys, adminKeys, loadPlayers, loadBattles, { targetRevision: 8 });
  assert.notEqual(changed["source-digest"], first["source-digest"]);
});

test("明示許可した初回staged候補だけを直接移行し、旧原本を変更しない", async () => {
  const { bucket, objects, master, candidate } = await setup();
  candidate.revision = 1;
  const index = JSON.parse(candidate.files[indexPath]);
  index["publish-revision"] = 1;
  candidate.files[indexPath] = JSON.stringify(index);
  objects.set(currentKey, { revision: 1, status: "staged", "candidate-key": candidateKey,
    "published-revision": 0, "published-candidate-key": null });
  const before = structuredClone(objects);
  const loadPlayers = async () => master;
  const loadBattles = async () => ({ batches: [], counts: { firestore: 0 }, "event-count": 0, "archive-present": {}, "unindexed-count": 0 });
  const migrate = options => prepareR2StaticMigration(bucket, 1, publicKeys, adminKeys, loadPlayers, loadBattles, options);
  await assert.rejects(() => migrate({ targetRevision: 2 }), /単一公開版/);
  const options = { targetRevision: 2, allowInitialStaged: true };
  const result = await migrate(options);
  assert.equal(result.prepared.catalog.revision, 2);
  assert.deepEqual(objects, before);
  await result.verifySource();
  objects.get(currentKey)["prepared-version"] = { versionId: "unknown" };
  await assert.rejects(() => migrate(options), /単一公開版/);
  delete objects.get(currentKey)["prepared-version"];
  objects.get(currentKey)["published-revision"] = 1;
  await assert.rejects(() => migrate(options), /単一公開版/);
});

test("初回staged候補の退避は参照原本全体を取得し、公開レポートには原本を含めない", async () => {
  const { bucket, objects, candidate } = await setup();
  candidate.revision = 1;
  const index = JSON.parse(candidate.files[indexPath]);
  index["publish-revision"] = 1;
  candidate.files[indexPath] = JSON.stringify(index);
  objects.set(currentKey, { revision: 1, status: "staged", "candidate-key": candidateKey,
    "published-revision": 0, "published-candidate-key": null });
  const before = structuredClone(objects);
  const result = await collectInitialStagedSource(bucket);
  assert.equal(result.report["tournament-count"], 1);
  assert.equal(result.report["player-count"], 2);
  assert.equal(result.report["object-count"], 3);
  assert.deepEqual(Object.keys(result.source.objects).sort(), [...objects.keys()].sort());
  assert.ok(!JSON.stringify(result.report).includes(owner.uid));
  assert.deepEqual(objects, before);
  objects.delete("preview/snapshots/" + snapshotId + ".json");
  await assert.rejects(() => collectInitialStagedSource(bucket), /不足/);
});
