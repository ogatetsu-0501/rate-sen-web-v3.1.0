import test from "node:test";
import assert from "node:assert/strict";
import { PublicationCoordinator, callPublicationCoordinator } from "../publication/static-publication-coordinator.mjs";
import { prepareStaticCatalog, CATALOG_PATH } from "../storage/static-data-catalog.mjs";
import { buildStaticBattleChanges, publishStaticBattleBatch, BATTLE_INDEX } from "../battle-analysis/static-battle-analysis.mjs";
import { publishStaticNotice } from "../notices/static-notice-publication.mjs";
import { reconcileStaticUpdate } from "../publication/static-update.mjs";
import { loadStaticPublicationStatus, releaseStaticDraftReservation } from "../publication/static-publication-status.mjs";
import { loadStaticTournamentCalculation, commitStaticTournament } from "../tournaments/static-tournament-publication.mjs";
import { buildStaticTournamentAsset, buildTournamentAsset, buildTournamentIndexEntry } from "../../packages/shared/src/tournament-asset.mjs";
import { snapshotCatalogEntry } from "../tournaments/snapshot-catalog.mjs";
import { ratingHistoryEventKeys } from "../rating/rating-history-validation.mjs";
import { collectTournamentStatisticsInput } from "../../packages/shared/src/statistics-input.mjs";
import { readFile } from "node:fs/promises";
import { publishStaticParts, publishStaticPlayer, deleteStaticPlayer, collectUsedPartIds } from "../masters/static-master-publication.mjs";
import { sealAdminAsset, openAdminAsset } from "../admin/static-admin-crypto.mjs";
import { buildStaticPlayerMaster, ADMIN_PLAYERS_PATH, toStaticDisplayPlayer } from "../players/static-player-master.mjs";

const INDEX = "/data/tournaments/index.json";
const RATING = "/data/rating-state.json";
const NOTICE = "/data/notices.json";
const keys = { "active-key-id": "test", keys: { test: Buffer.alloc(32, 11).toString("base64") } };
const admin = { uid: "admin", role: "super-admin" };
const uuid = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const version = n => ({ versionId: uuid(n * 2), deploymentId: uuid(n * 2 + 1) });
function batch(n, owner = "user") {
  return { version: 1, "batch-id": uuid(n), "owner-id": owner,
    "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] }, "right-bey": { parts: ["Bl-B", "Ra-B", "Bi-B"] },
    events: Array.from({ length: 50 }, () => ({ side: "left", finish: "spin" })),
    "created-at": "2026-11-26T00:00:00Z" };
}

// DOの原子的状態更新とStatic Assetsの一括切替を模擬します。実サービスは使用しません。
async function setup(extra = {}) {
  const initial = await prepareStaticCatalog(undefined, undefined, 7, {
    ...await buildStaticBattleChanges([], keys),
    [INDEX]: JSON.stringify({ version: 2, "publish-revision": 7, tournaments: [] }),
    [RATING]: '{"players":{}}', [NOTICE]: '{"notices":[]}', ...extra,
  });
  let files = new Map();
  let active = version(7);
  let prepared;
  let state = new Map();
  let tail = Promise.resolve();
  const storage = { transaction(callback) {
    const work = tail.then(async () => {
      let draft = structuredClone(state);
      const value = await callback({ async get(key) { return structuredClone(draft.get(key)); }, async put(key, next) { draft.set(key, structuredClone(next)); } });
      state = draft;
      return value;
    });
    tail = work.catch(() => {});
    return work;
  } };
  const coordinator = new PublicationCoordinator({ storage });
  const namespace = { idFromName: name => name, get: () => ({ fetch: (url, options) => coordinator.fetch(new Request(url, options)) }) };
  const call = (action, input) => callPublicationCoordinator(namespace, action, input);
  async function materialize(plan) {
    return new Map(await Promise.all(Object.entries(plan.manifest).map(async ([path, entry]) =>
      [path, Buffer.from(await plan.get(entry.hash), "base64").toString("utf8")])));
  }
  files = await materialize(initial);
  await call("initialize", { revision: 7, active, "catalog-digest": initial["catalog-digest"] });
  const env = { PUBLICATION_COORDINATOR: namespace, STATIC_ASSETS: { async fetch(request) {
    const path = new URL(request.url).pathname;
    return files.has(path) ? new Response(files.get(path)) : new Response(null, { status: 404 });
  } } };
  let creates = 0;
  const operations = {
    async active() { return active; },
    async create(_config, plan, revision) {
      creates++;
      prepared = await materialize(plan);
      return { versionId: version(revision).versionId, previousVersionId: active.versionId, previousDeploymentId: active.deploymentId };
    },
    async activate(_config, target, _fetcher, beforeSwitch) {
      await beforeSwitch();
      files = prepared;
      active = { versionId: target.versionId, deploymentId: version((await call("status")).revision + 1).deploymentId };
    },
  };
  return { env, operations, call, files: () => files, creates: () => creates };
}

test("詳細対戦投稿を静的JSONに確定し、別のデータを保持する。同一ID再送は再配信しない", async () => {
  const { env, operations, files, creates } = await setup();
  const owner = "synthetic-private-batch-owner";
  const first = await publishStaticBattleBatch(env, owner, batch(101, owner), keys, operations);
  assert.equal(first.revision, 8);
  assert.equal(first.reused, false);
  const result = await publishStaticBattleBatch(env, owner, batch(102, owner), keys, operations);
  assert.equal(result.revision, 9);
  const indexText = files().get(BATTLE_INDEX);
  const index = JSON.parse(indexText);
  assert.deepEqual(Object.keys(index).sort(), ["batches", "version"]);
  assert.equal(indexText.includes(owner), false);
  assert.equal(index.batches.length, 2);
  for (const entry of index.batches) {
    assert.deepEqual(Object.keys(entry).sort(), ["asset-path", "batch-id"]);
    const text = files().get(entry["asset-path"]);
    assert.equal(typeof text, "string");
    assert.equal(text.includes(owner), false);
    const asset = JSON.parse(text);
    assert.deepEqual(Object.keys(asset).sort(), ["private-data", "version"]);
    assert.deepEqual(Object.keys(asset["private-data"]).sort(), ["ciphertext", "iv", "key-id"]);
  }
  assert.equal(files().get(RATING), '{"players":{}}');
  assert.equal(files().get(NOTICE), '{"notices":[]}');
  assert.equal(JSON.parse(files().get(INDEX))["publish-revision"], 9);
  const catalogText = files().get(CATALOG_PATH);
  const catalog = JSON.parse(catalogText);
  assert.equal(catalog.revision, 9);
  assert.equal(catalogText.includes(owner), false);
  const expectedBatchPaths = [101, 102].map(n => `/data/battle-analysis/2026-11/${uuid(n)}.json`);
  const catalogBatchPaths = Object.keys(catalog.manifest)
    .filter(path => path.startsWith("/data/battle-analysis/") && path !== BATTLE_INDEX);
  // Both inventories must agree exactly: a known batch ID is public, its owner is not.
  assert.deepEqual(index.batches.map(entry => entry["asset-path"]).sort(), expectedBatchPaths);
  assert.deepEqual(catalogBatchPaths.sort(), expectedBatchPaths);
  for (const path of [BATTLE_INDEX, ...expectedBatchPaths]) {
    assert.deepEqual(Object.keys(catalog.manifest[path]).sort(), ["hash", "size"]);
    assert.equal(catalog.manifest[path].size, Buffer.byteLength(files().get(path)));
  }
  const reused = await publishStaticBattleBatch(env, owner, batch(101, owner), keys, operations);
  assert.equal(reused.reused, true);
  assert.equal(reused.revision, 9);
  assert.equal(creates(), 2);
  const changed = batch(101, owner);
  changed.events[49].finish = "burst";
  await assert.rejects(() => publishStaticBattleBatch(env, owner, changed, keys, operations), { status: 409 });
  await assert.rejects(() => publishStaticBattleBatch(env, "other", batch(101, owner), keys, operations), { status: 400 });
  assert.equal(creates(), 2);
});

test("同じ確定版に対するお知らせと詳細対戦の競合では一方だけ確定する", async () => {
  const { env, operations, files, call } = await setup();
  const notice = { "expected-revision": 7, "notice-id": "notice-1", "draft-token": uuid(300),
    notice: { "published-on": "2026-11-26", title: "お知らせ", url: "" } };
  const results = await Promise.allSettled([
    publishStaticBattleBatch(env, "user", batch(101), keys, operations),
    publishStaticNotice(env, admin, notice, operations),
  ]);
  assert.equal(results.filter(value => value.status === "fulfilled").length, 1);
  assert.equal((await call("status")).revision, 8);
  if (!JSON.parse(files().get(BATTLE_INDEX)).batches.length) {
    await publishStaticBattleBatch(env, "user", batch(101), keys, operations);
  } else {
    await assert.rejects(() => publishStaticNotice(env, admin, notice, operations), { status: 409 });
    await publishStaticNotice(env, admin, { ...notice, "expected-revision": 8 }, operations);
  }
  assert.equal((await call("status")).revision, 9);
  assert.equal(JSON.parse(files().get(BATTLE_INDEX)).batches.length, 1);
  assert.equal(JSON.parse(files().get(NOTICE)).notices.length, 1);
  assert.equal(files().get(RATING), '{"players":{}}');
  await assert.rejects(() => publishStaticNotice(env, { uid: "normal", role: "admin" }, { ...notice, "expected-revision": 9 }, operations), { status: 403 });
});

test("お知らせを追加・修正・削除しても、別のお知らせと公開済みデータを保持する", async () => {
  const untouched = {
    "notice-id": "fixture-existing", "published-on": "2026-11-20", title: "別のお知らせ", url: "",
    "created-at": "2026-11-19T00:00:00.000Z", "updated-at": "2026-11-19T00:00:00.000Z",
  };
  const { env, operations, files, call, creates } = await setup({
    [NOTICE]: JSON.stringify({ version: 1, notices: [untouched] }),
  });
  const rating = files().get(RATING);
  const analysis = files().get(BATTLE_INDEX);
  const id = "fixture-notice-lifecycle";
  function readNotices() {
    const document = JSON.parse(files().get(NOTICE));
    assert.deepEqual(Object.keys(document).sort(), ["generated-at", "notices", "version"]);
    for (const row of document.notices) {
      assert.deepEqual(Object.keys(row).sort(), [
        "created-at", "notice-id", "published-on", "title", "updated-at", "url",
      ]);
    }
    return document.notices;
  }
  const publish = (revision, token, notice) => publishStaticNotice(env, admin, {
    "expected-revision": revision, "notice-id": id, "draft-token": uuid(token), notice,
  }, operations);

  const first = await publish(7, 801, { "published-on": "2026-11-26", title: " 合成のお知らせ ", url: "" });
  assert.equal(first.revision, 8);
  const [created, original] = readNotices();
  assert.equal(created["notice-id"], id);
  assert.equal(created.title, "合成のお知らせ");
  assert.deepEqual(original, untouched);

  const second = await publish(8, 802, {
    "published-on": "2026-11-24", title: "合成のお知らせ（更新）", url: " https://example.invalid/notice ",
  });
  assert.equal(second.revision, 9);
  const [edited, preserved] = readNotices();
  assert.equal(edited["notice-id"], id);
  assert.equal(edited["published-on"], "2026-11-24");
  assert.equal(edited.title, "合成のお知らせ（更新）");
  assert.equal(edited.url, "https://example.invalid/notice");
  assert.equal(edited["created-at"], created["created-at"]);
  assert.deepEqual(preserved, untouched);

  const last = await publish(9, 803, null);
  assert.equal(last.revision, 10);
  assert.deepEqual(readNotices(), [untouched]);
  assert.equal(files().get(RATING), rating);
  assert.equal(files().get(BATTLE_INDEX), analysis);
  assert.equal((await call("status")).revision, 10);
  assert.equal(creates(), 3);
});

test("配信結果不明の間は次の投稿を止め、本人の照合後に再送できる", async () => {
  const { env, operations, call, creates } = await setup();
  const failing = { ...operations, async activate(...args) {
    await operations.activate(...args);
    throw new Error("response lost");
  } };
  await assert.rejects(() => publishStaticBattleBatch(env, "user", batch(101), keys, failing), { status: 503 });
  assert.equal((await call("status")).reservation.phase, "activation");
  await assert.rejects(() => publishStaticBattleBatch(env, "another", batch(102, "another"), keys, operations), { status: 409 });
  await assert.rejects(() => reconcileStaticUpdate(env, { uid: "other", role: "user" }, operations), { status: 403 });
  assert.deepEqual(await reconcileStaticUpdate(env, { uid: "user", role: "user" }, operations), { revision: 8, status: "published" });
  const reused = await publishStaticBattleBatch(env, "user", batch(101), keys, operations);
  assert.equal(reused.reused, true);
  assert.equal(creates(), 1);
});

test("旧投稿の同一IDを統合し、異なる内容の重複を移行前に拒否する", async () => {
  const value = batch(101);
  const changes = await buildStaticBattleChanges([value, structuredClone(value)], keys);
  assert.equal(JSON.parse(changes[BATTLE_INDEX]).batches.length, 1);
  const edited = structuredClone(value);
  edited.events[0].finish = "burst";
  await assert.rejects(() => buildStaticBattleChanges([value, edited], keys), { status: 409 });
});


const STATE = "/data/admin/publication-state.json";
const HISTORY = "/data/admin/rating-history.json";
const PARTS = "/data/parts.json";
const PLAYERS = "/data/players.json";
const TOURNAMENT = "/data/admin/tournaments/test.json";
const date = "2026-11-26T00:00:00Z";
const existingPlayer = {
  "management-id": "0001", "created-by-uid": "owner", "player-name": "匿名者の本名",
  "is-anonymous": true, "login-id": "", "firebase-uid": "", "is-active": true,
  "is-rating-participant": true, "is-login-enabled": true, "created-at": date, "updated-at": date,
};
const attrs = [{ "management-id": "0001", "created-at": date, "is-rating-participant": true }];
const publicPlayers = { version: 1, players: [{ "player-id": "0001", "public-name": "ユーザー001", "is-active": true }] };
const playerAdmin = { uid: "owner", role: "admin" };

async function masterSetup(usedPartIds = [], initialPlayer = null) {
  const attributes = initialPlayer ? attrs.concat({ "management-id": initialPlayer["management-id"], "created-at": initialPlayer["created-at"], "is-rating-participant": true }) : attrs;
  const state = { version: 1, "calculation-players": attributes, "snapshot-catalog": [{
    path: TOURNAMENT, tournament: { "tournament-id": "test", "participant-ids": ["0001"], revision: 1, "held-on": "2026-11-26", "created-at": date },
    "used-part-ids": usedPartIds,
  }] };
  const history = { version: 1, resets: [], checkpoints: [{
    "event-key": ratingHistoryEventKeys(state["snapshot-catalog"].map(({ tournament }) => ({ tournament })), [])[0],
    players: { "0001": { rating: 1710, deviation: 100, volatility: 0.06, "last-participated-on": "2026-11-26" } },
  }] };
  const parts = { version: 1, categories: [{ "type-id": "blade", name: "Blade", "next-part-number": 2 }], parts: [
    { "part-id": "blade-0001", "type-id": "blade", "part-name-id": "0001", name: "A", enabled: true },
  ] };
  const rating = { version: 1, players: { "0001": { rating: 1710, deviation: 100, volatility: 0.06 } } };
  const published = structuredClone(publicPlayers);
  if (initialPlayer) {
    const id = initialPlayer["management-id"];
    published.players.push({ "player-id": id, "public-name": initialPlayer["player-name"], "is-active": true });
    const initial = { rating: 1500, deviation: 350, volatility: 0.06 };
    rating.players[id] = initial;
    history.checkpoints[0].players[id] = initial;
  }
  return setup({
    [INDEX]: JSON.stringify({ version: 2, "publish-revision": 7, tournaments: [{ "tournament-id": "test", "participant-ids": ["0001"] }] }),
    [STATE]: await sealAdminAsset(STATE, state, keys),
    [HISTORY]: await sealAdminAsset(HISTORY, history, keys),
    [TOURNAMENT]: await sealAdminAsset(TOURNAMENT, { version: 2 }, keys),
    [ADMIN_PLAYERS_PATH]: await buildStaticPlayerMaster(published, attributes, initialPlayer ? [existingPlayer, initialPlayer] : [existingPlayer], keys),
    [PLAYERS]: JSON.stringify(published), [PARTS]: JSON.stringify(parts), [RATING]: JSON.stringify(rating),
  });
}

test("パーツの独立追加は既存採番を利用し、大会原本・レート・統計を変更しない", async () => {
  const { env, operations, files } = await masterSetup();
  const original = new Map(files());
  const input = { "expected-revision": 7, "draft-token": uuid(301), additions: [{ "type-id": "blade", name: "B" }] };
  await assert.rejects(() => publishStaticParts(env, playerAdmin, input, keys, operations), { status: 403 });
  const result = await publishStaticParts(env, admin, input, keys, operations);
  assert.equal(result.revision, 8);
  const data = JSON.parse(files().get(PARTS));
  assert.deepEqual(Object.keys(data).sort(), ["categories", "parts", "updated-at", "version"]);
  assert.deepEqual(data.parts.at(-1), {
    "part-id": "blade-0002", "type-id": "blade", "part-name-id": "0002", name: "B", enabled: true,
  });
  assert.deepEqual(data.categories, [{ "type-id": "blade", name: "Blade", "next-part-number": 3 }]);
  assert.deepEqual(data.parts.slice(0, -1), JSON.parse(original.get(PARTS)).parts);
  for (const path of [TOURNAMENT, STATE, HISTORY, RATING, PLAYERS, BATTLE_INDEX, ADMIN_PLAYERS_PATH]) {
    assert.equal(files().get(path), original.get(path));
  }
});

test("過去に使われた未登録パーツIDは要約だけで検出する", async () => {
  const used = collectUsedPartIds({ "bey-entries": { "0001": [{ parts: ["blade-0002", ""] }] } });
  assert.deepEqual(used, ["blade-0002"]);
  const { env, operations, creates } = await masterSetup(used);
  await assert.rejects(() => publishStaticParts(env, admin, {
    "expected-revision": 7, "draft-token": uuid(301), additions: [{ "type-id": "blade", name: "B" }],
  }, keys, operations), { status: 409 });
  assert.equal(creates(), 0);
});

test("匿名選手の表示更新は公開名と管理原本のみ更新し、他担当選手や認証変更を拒否する", async () => {
  const { env, operations, files, creates } = await masterSetup();
  const input = { "expected-revision": 7, "draft-token": uuid(302), "player-id": "0001" };
  const changed = { ...existingPlayer, "player-name": "変更後の本名", "is-active": false };
  const load = async () => ({ player: changed, token: input["draft-token"], "base-player-key": JSON.stringify(existingPlayer) });
  await assert.rejects(() => publishStaticPlayer(env, { uid: "other", role: "admin" }, input, keys, load, false, operations), { status: 403 });
  await assert.rejects(() => publishStaticPlayer(env, playerAdmin, input, keys, async () => ({
    player: { ...changed, "firebase-uid": "changed" }, token: input["draft-token"], "base-player-key": JSON.stringify(existingPlayer),
  }), false, operations), { status: 409 });
  await assert.rejects(() => publishStaticPlayer(env, playerAdmin, input, keys, async () => ({
    player: changed, token: uuid(303),
  }), false, operations), { status: 409 });
  await assert.rejects(() => publishStaticPlayer(env, playerAdmin, input, keys, async () => ({
    player: changed, token: input["draft-token"], "base-player-key": JSON.stringify({ ...existingPlayer, "player-name": "古い基準" }),
  }), false, operations), { status: 409 });
  assert.equal(creates(), 0);
  const previous = new Map(files());
  const result = await publishStaticPlayer(env, playerAdmin, input, keys, load, false, operations);
  assert.equal(result.revision, 8);
  assert.equal(creates(), 1);
  assert.deepEqual(JSON.parse(files().get(PLAYERS)).players, [{ "player-id": "0001", "public-name": "ユーザー001", "is-active": false }]);
  assert.equal(files().get(PLAYERS).includes("変更後の本名"), false);
  const originals = await openAdminAsset(ADMIN_PLAYERS_PATH, files().get(ADMIN_PLAYERS_PATH), keys);
  assert.equal(originals.version, 2);
  assert.deepEqual(originals.players, [toStaticDisplayPlayer(changed)]);
  for (const path of [STATE, HISTORY, RATING, TOURNAMENT, PARTS]) assert.equal(files().get(path), previous.get(path));
});

test("新規選手は既存レートを維持し、対象者にだけ初期レートを追加する", async () => {
  const { env, operations, files } = await masterSetup();
  const previous = JSON.parse(files().get(RATING));
  const input = { "expected-revision": 7, "draft-token": uuid(304), "player-id": "0002" };
  const player = { ...existingPlayer, "management-id": "0002", "player-name": "新規", "login-id": "", "firebase-uid": "" };
  const load = async () => ({ player, token: input["draft-token"], "base-player-key": "" });
  const result = await publishStaticPlayer(env, playerAdmin, input, keys, load, true, operations);
  assert.equal(result.revision, 8);
  const rating = JSON.parse(files().get(RATING));
  assert.deepEqual(rating.players["0001"], previous.players["0001"]);
  assert.equal(rating.players["0002"].rating, 1500);
  const state = await openAdminAsset(STATE, files().get(STATE), keys);
  assert.equal(state["calculation-players"].length, 2);
  const third = { ...player, "management-id": "0003", "is-rating-participant": false };
  await publishStaticPlayer(env, playerAdmin, { ...input, "expected-revision": 8, "player-id": "0003", "draft-token": uuid(305) },
    keys, async () => ({ player: third, token: uuid(305), "base-player-key": "" }), true, operations);
  assert.equal(Object.hasOwn(JSON.parse(files().get(RATING)).players, "0003"), false);
});


const fixture = JSON.parse(await readFile(new URL("../fixtures/sample-snapshot.json", import.meta.url), "utf8"));
const generalKeys = { "active-key-id": "general", keys: { general: Buffer.alloc(32, 7).toString("base64") } };
const STATS = "/data/statistics.json";

async function tournamentSetup(extra = {}, earlierCount = 0) {
  const old = { version: 2, tournament: { ...fixture.tournament, "tournament-id": "old", "held-on": "2026-10-20",
    "created-at": "2026-10-01T00:00:00Z", "owner-uid": "other", "created-by-uid": "other", "manager-uids": [] },
    matches: fixture.matches };
  const earlier = Array.from({ length: earlierCount }, (_, i) => ({
    ...old, tournament: { ...old.tournament, "tournament-id": "earlier-" + i,
      "held-on": "2026-10-" + String(i + 2).padStart(2, "0") },
  }));
  const published = await Promise.all([...earlier, old].map(async snapshot => {
    const path = "/data/admin/tournaments/" + snapshot.tournament["tournament-id"] + ".json";
    const asset = await buildStaticTournamentAsset(snapshot, generalKeys);
    return { snapshot, path, asset, sealed: await sealAdminAsset(path, snapshot, keys) };
  }));
  const { path, asset } = published.at(-1);
  const history = { version: 1, resets: [], checkpoints: ratingHistoryEventKeys([...earlier, old], []).map(key => ({
    "event-key": key, players: fixture["rating-state"].players,
  })) };
  const state = { version: 1, "statistics-reuse-version": null,
    "calculation-players": ["0001", "0002"].map(id => ({ "management-id": id, "created-at": "2026-09-01T00:00:00Z", "is-rating-participant": true })),
    "snapshot-catalog": published.map(row => ({ path: row.path, tournament: snapshotCatalogEntry(row.path, row.snapshot.tournament).tournament,
      "statistics-input": collectTournamentStatisticsInput(row.snapshot), "used-part-ids": [] })),
  };
  const context = await setup({
    [INDEX]: JSON.stringify({ version: 2, "publish-revision": 7,
      tournaments: published.slice().reverse().map(row => buildTournamentIndexEntry(row.snapshot.tournament, row.asset.path)) }),
    [PLAYERS]: JSON.stringify({ players: ["0001", "0002"].map(id => ({ "player-id": id, "public-name": id, "is-active": true })) }),
    [PARTS]: '{"parts":[]}', [STATS]: JSON.stringify(fixture.statistics),
    [STATE]: await sealAdminAsset(STATE, state, keys), [HISTORY]: await sealAdminAsset(HISTORY, history, keys),
    ...Object.fromEntries(published.flatMap(row => [[row.path, row.sealed], [row.asset.path, JSON.stringify(row.asset.data)]])),
    ...extra,
  });
  const proposal = { "expected-revision": 7, "expected-tournament-revision": 0, "draft-token": uuid(400),
    tournament: { ...fixture.tournament, "tournament-id": "new", "owner-uid": "forged" }, matches: fixture.matches };
  return { ...context, old, path, publicPath: asset.path, proposal };
}

async function commitInput(scope, builder = buildStaticTournamentAsset) {
  const ratings = [{ "player-id": "0001", rating: 1800, "rating-change": 30 }, { "player-id": "0002", rating: 1200, "rating-change": -30 }];
  const basis = Object.fromEntries(["0001", "0002"].map(id => [id, { "rating-before": 1500, "deviation-before": 100,
    "rating-after": ratings.find(rating => rating["player-id"] === id).rating, "contribution-deviation": 100 }]));
  const updates = await Promise.all(scope.bundles.map(async bundle => ({
    "tournament-id": bundle.tournament["tournament-id"], "public-ratings": ratings, "match-rating-basis": basis,
    "prepared-asset": JSON.stringify((await builder({ tournament: { ...bundle.tournament, "public-ratings": ratings },
      matches: bundle.matches, "match-rating-basis": basis }, generalKeys)).data),
  })));
  const period = (type, key) => ({ ...fixture.statistics.cumulative, "scope-type": type, "scope-key": key, label: key });
  const tournaments = scope.bundles.map(bundle => bundle.tournament).concat(scope["rating-prefix"]);
  const ids = tournaments.map(t => t["tournament-id"]);
  const months = [...new Set(tournaments.map(t => t["held-on"].slice(0, 7)))];
  return { "expected-revision": scope.revision, "rating-updates": updates,
    checkpoints: scope["checkpoint-event-keys"].map(key => ({ "event-key": key, players: fixture["rating-state"].players })),
    "rating-state": fixture["rating-state"],
    "statistics-mode": "full-v1", statistics: { ...fixture.statistics,
      tournaments: ids.map(id => period("tournament", id)), months: months.map(month => period("month", month)) },
    "statistics-input-updates": scope.bundles.filter(bundle => bundle.tournament["tournament-id"] === scope.tournamentId)
      .map(collectTournamentStatisticsInput),
  };
}

test("大会の計算・確定は確定データの通信失敗を固定案内にし、予約と公開版を変えない", async () => {
  const { env, operations, proposal, call, files, creates } = await tournamentSetup();
  const before = new Map(files());
  const assets = env.STATIC_ASSETS;
  const failingEnv = (target, readBody) => {
    let reads = 0;
    const broken = () => {
      reads++;
      throw new Error(readBody ? "合成通信の本文を確認できません" : "合成通信切断");
    };
    return [{ ...env, STATIC_ASSETS: { async fetch(request) {
      if (new URL(request.url).pathname !== target) return assets.fetch(request);
      if (!readBody) return broken();
      return { ok: true, text: broken };
    } } }, () => reads];
  };
  const message = "大会の計算に必要な確定データを読み取れません。";
  const [calculationEnv, calculationReads] = failingEnv(STATE, false);
  await assert.rejects(() => loadStaticTournamentCalculation(calculationEnv, playerAdmin, proposal, keys, operations),
    { status: 401, message });
  assert.equal(calculationReads(), 1);
  assert.equal((await call("status")).reservation, null);
  const scope = await loadStaticTournamentCalculation(env, playerAdmin, proposal, keys, operations);
  const input = await commitInput(scope);
  const reserved = await call("status");
  const [commitEnv, commitReads] = failingEnv(HISTORY, true);
  await assert.rejects(() => commitStaticTournament(commitEnv, playerAdmin, proposal, input, keys, generalKeys, operations),
    { status: 400, message });
  assert.equal(commitReads(), 1);
  assert.deepEqual(await call("status"), reserved);
  assert.deepEqual(files(), before);
  assert.equal(creates(), 0);
});

test("新大会を計算・公開し、先行大会と履歴を維持する。運営情報は一般鍵に含めない", async () => {
  const { env, operations, proposal, files, call, path, publicPath } = await tournamentSetup();
  const before = new Map(files());
  const scope = await loadStaticTournamentCalculation(env, playerAdmin, proposal, keys, operations);
  assert.equal(scope["asset-format"], "static-v1");
  assert.equal(scope["statistics-input-mode"], "browser-v1");
  assert.equal(Object.hasOwn(scope, "storage"), false);
  assert.equal(Object.hasOwn(scope, "storage-base"), false);
  assert.deepEqual(scope["recalculated-tournament-ids"], ["new"]);
  assert.equal(scope["rating-prefix"][0]["tournament-id"], "old");
  assert.equal(scope.bundles[0].tournament["owner-uid"], playerAdmin.uid);
  assert.deepEqual(await loadStaticTournamentCalculation(env, playerAdmin, proposal, keys, operations), scope);
  const state = await call("status");
  assert.match(state.reservation["proposal-digest"], /^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(state.reservation, "tournament"), false);
  const input = await commitInput(scope);
  const edited = structuredClone(proposal);
  edited.tournament["tournament-name"] = "変更";
  await assert.rejects(() => commitStaticTournament(env, playerAdmin, edited, input, keys, generalKeys, operations), { status: 409 });
  const insecure = await commitInput(scope, buildTournamentAsset);
  await assert.rejects(() => commitStaticTournament(env, playerAdmin, proposal, insecure, keys, generalKeys, operations), /非公開項目/);
  const result = await commitStaticTournament(env, playerAdmin, proposal, input, keys, generalKeys, operations);
  assert.deepEqual(result, { revision: 8, status: "published", "published-revision": 8 });
  assert.equal(files().get(path), before.get(path));
  assert.equal(files().get(publicPath), before.get(publicPath));
  assert.equal(files().get(BATTLE_INDEX), before.get(BATTLE_INDEX));
  const newPath = "/data/admin/tournaments/new.json";
  const original = await openAdminAsset(newPath, files().get(newPath), keys);
  assert.equal(original.tournament["owner-uid"], playerAdmin.uid);
  assert.equal(JSON.parse(files().get(INDEX)).tournaments.length, 2);
  assert.equal((await openAdminAsset(HISTORY, files().get(HISTORY), keys)).checkpoints.length, 2);
});

for (const priorCount of [1, 17]) {
  test(`大会 ${priorCount} 件の後に追加しても、既存原本を読まず新大会のアセットだけ追加する`, async () => {
    const { env, operations, proposal, files, creates } = await tournamentSetup({}, priorCount - 1);
    const oldManifest = JSON.parse(files().get(CATALOG_PATH)).manifest;
    const isTournamentAsset = path => /^\/data\/(?:admin\/tournaments\/|tournaments\/\d{4}-\d{2}\/)/.test(path);
    const originalReads = [];
    let serviceReads = true;
    const measuredEnv = { ...env, STATIC_ASSETS: { async fetch(request) {
      const path = new URL(request.url).pathname;
      if (serviceReads && isTournamentAsset(path)) originalReads.push(path);
      return env.STATIC_ASSETS.fetch(request);
    } } };
    const localOps = { ...operations, async create(...args) {
      // 配信のモックは全ファイル本体を確認するため、サービス側の必要な読み取りとは分けて数える。
      serviceReads = false;
      try { return await operations.create(...args); }
      finally { serviceReads = true; }
    } };

    const scope = await loadStaticTournamentCalculation(measuredEnv, playerAdmin, proposal, keys, localOps);
    assert.equal(scope["rating-prefix"].length, priorCount);
    assert.deepEqual(scope["recalculated-tournament-ids"], ["new"]);
    assert.deepEqual(scope.bundles.map(row => row.tournament["tournament-id"]), ["new"]);
    assert.deepEqual(originalReads, []);
    assert.equal(creates(), 0);

    const input = await commitInput(scope);
    const result = await commitStaticTournament(measuredEnv, playerAdmin, proposal, input, keys, generalKeys, localOps);
    assert.equal(result["published-revision"], 8);
    assert.equal(creates(), 1);
    assert.deepEqual(originalReads, []);
    const nextManifest = JSON.parse(files().get(CATALOG_PATH)).manifest;
    const originalPaths = Object.keys(oldManifest).filter(isTournamentAsset);
    assert.equal(originalPaths.length, priorCount * 2);
    for (const path of originalPaths) assert.deepEqual(nextManifest[path], oldManifest[path], path);
    assert.deepEqual(Object.keys(nextManifest).filter(path => isTournamentAsset(path) && !Object.hasOwn(oldManifest, path)).sort(), [
      "/data/admin/tournaments/new.json",
      "/data/tournaments/2026-11/new.json",
    ]);
    assert.equal(JSON.parse(files().get(INDEX)).tournaments.length, priorCount + 1);
  });
}

test("選手・大会・お知らせの確定後、公開JSONに匿名者の本名と運営用情報が含まれない", async () => {
  const owner = { uid: "synthetic-owner-private", role: "admin" };
  const anonymous = { ...existingPlayer, "created-by-uid": owner.uid,
    "player-name": "synthetic-original-private-name", "created-at": "2026-09-01T00:00:00Z" };
  const other = { ...anonymous, "management-id": "0002", "player-name": "公開選手B", "is-anonymous": false };
  const display = { version: 1, players: [
    { "player-id": "0001", "public-name": "ユーザー001", "is-active": true },
    { "player-id": "0002", "public-name": "公開選手B", "is-active": true },
  ] };
  const originals = [anonymous, other];
  const attributes = originals.map(player => ({
    "management-id": player["management-id"], "created-at": player["created-at"], "is-rating-participant": true,
  }));
  const { env, operations, proposal, files } = await tournamentSetup({
    [PLAYERS]: JSON.stringify(display),
    [ADMIN_PLAYERS_PATH]: await buildStaticPlayerMaster(display, attributes, originals, keys),
  });
  const changed = { ...anonymous, "player-name": "synthetic-updated-private-name" };
  // 最終版だけでは、一つ前の公開で一時的に混入した値を見落とす。
  const privateMarkers = [anonymous["player-name"], changed["player-name"], owner.uid, uuid(610), uuid(611), uuid(612)];
  const privateFields = new Set([
    "owner-uid", "created-by-uid", "manager-uids", "login-id", "firebase-uid", "draft-token",
    "grants-next-placement-rating-protection", "player-1-score", "player-2-score", "bey-entries",
    "match-rating-basis", "rating-changes-by-match",
  ]);
  function checkPublishedFiles(revision) {
    const release = files();
    assert.equal(JSON.parse(release.get(CATALOG_PATH)).revision, revision);
    // 管理用の暗号化ファイルも含め、配信された全ファイルの平文を検査する。
    for (const [path, text] of release) {
      JSON.parse(text, (field, value) => {
        assert.equal(privateFields.has(field), false, `Unexpected private field in r${revision} ${path}: ${field}`);
        for (const marker of privateMarkers) {
          assert.equal(field.includes(marker) || (typeof value === "string" && value.includes(marker)),
            false, `Unexpected private value in r${revision} ${path}`);
        }
        return value;
      });
    }
  }
  const playerInput = { "expected-revision": 7, "draft-token": uuid(610), "player-id": "0001" };
  const playerResult = await publishStaticPlayer(env, owner, playerInput, keys, async () => ({
    player: changed, token: playerInput["draft-token"], "base-player-key": JSON.stringify(anonymous),
  }), false, operations);
  assert.equal(playerResult.revision, 8);
  checkPublishedFiles(8);
  const nextProposal = { ...proposal, "expected-revision": 8, "draft-token": uuid(611) };
  const scope = await loadStaticTournamentCalculation(env, owner, nextProposal, keys, operations);
  const tournament = await commitStaticTournament(env, owner, nextProposal, await commitInput(scope), keys, generalKeys, operations);
  assert.equal(tournament.revision, 9);
  checkPublishedFiles(9);
  const noticeTitle = "合成公開お知らせ";
  const notice = await publishStaticNotice(env, admin, {
    "expected-revision": 9, "notice-id": "notice-privacy-test", "draft-token": uuid(612),
    notice: { "published-on": "2026-11-26", title: noticeTitle, url: "" },
  }, operations);
  assert.equal(notice.revision, 10);
  checkPublishedFiles(10);

  const final = files();
  const index = JSON.parse(final.get(INDEX));
  assert.deepEqual(index.tournaments.map(entry => entry["tournament-id"]).sort(), ["new", "old"]);
  assert.equal(index["publish-revision"], 10);
  const publicPaths = [PLAYERS, INDEX, STATS, RATING, NOTICE, PARTS, ...index.tournaments.map(entry => entry["asset-path"])];
  for (const path of publicPaths) assert.equal(final.has(path), true, `Missing public file: ${path}`);
  const publishedPlayers = JSON.parse(final.get(PLAYERS));
  assert.equal(publishedPlayers.version, display.version);
  assert.deepEqual(publishedPlayers.players, display.players);
  assert.equal(JSON.parse(final.get(NOTICE)).notices[0].title, noticeTitle);
  assert.deepEqual(Object.keys(JSON.parse(final.get(RATING)).players).sort(), ["0001", "0002"]);
  assert.equal(JSON.parse(final.get(STATS)).tournaments.length, 2);
  const generalKey = await crypto.subtle.importKey("raw", Buffer.from(generalKeys.keys.general, "base64"), "AES-GCM", false, ["decrypt"]);
  for (const row of index.tournaments) {
    const asset = JSON.parse(final.get(row["asset-path"]));
    assert.deepEqual(asset["public-data"]["participant-ids"], ["0001", "0002"]);
    const detail = asset["private-data"];
    assert.deepEqual(Object.keys(detail).sort(), ["ciphertext", "iv", "key-id"]);
    // 公開済みの大会を一般利用者の鍵で読んでも、管理専用の情報は復元できない。
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Buffer.from(detail.iv, "base64") },
      generalKey, Buffer.from(detail.ciphertext, "base64"));
    const decoded = JSON.parse(new TextDecoder().decode(plaintext));
    const ratingField = row["tournament-id"] === "new" ? "match-rating-basis" : "rating-changes-by-match";
    assert.deepEqual(Object.keys(decoded).sort(), ["bey-entries", ratingField, "results"]);
    assert.deepEqual(decoded.results, { "m-1": [4, 2] });
  }
  const publishedOriginals = await openAdminAsset(ADMIN_PLAYERS_PATH, final.get(ADMIN_PLAYERS_PATH), keys);
  assert.equal(publishedOriginals.players.find(player => player["management-id"] === "0001")["player-name"], changed["player-name"]);
  const publishedTournament = await openAdminAsset("/data/admin/tournaments/new.json", final.get("/data/admin/tournaments/new.json"), keys);
  assert.equal(publishedTournament.tournament["owner-uid"], owner.uid);
});

test("他管理者の大会修正は予約を取る前に拒否する", async () => {
  const { env, operations, old, proposal, call } = await tournamentSetup();
  const edited = { ...proposal, "expected-tournament-revision": 1,
    tournament: { ...old.tournament, revision: 2 }, matches: old.matches };
  await assert.rejects(() => loadStaticTournamentCalculation(env, playerAdmin, edited, keys, operations), { status: 403 });
  assert.equal((await call("status")).reservation, null);
});


test("本人の確定記録は他管理者や詳細対戦の後続公開で消えない", async () => {
  const { env, operations } = await setup();
  const input = { "expected-revision": 7, "notice-id": "notice-1", "draft-token": uuid(550),
    notice: { "published-on": "2026-11-26", title: "お知らせ", url: "" } };
  await publishStaticNotice(env, admin, input, operations);
  await publishStaticBattleBatch(env, admin.uid, batch(551, admin.uid), keys, operations);
  const other = { uid: "other", role: "super-admin" };
  await publishStaticNotice(env, other, { ...input, "expected-revision": 9, "notice-id": "notice-2", "draft-token": uuid(552) }, operations);
  const status = await loadStaticPublicationStatus(env, admin);
  assert.equal(status.revision, 10);
  assert.deepEqual(status["published-draft-receipt"], { revision: 8, "draft-token": uuid(550), "draft-target-id": "notice-1" });
  const otherStatus = await loadStaticPublicationStatus(env, other);
  assert.equal(otherStatus["published-draft-receipt"]["draft-token"], uuid(552));
  assert.equal(JSON.stringify(otherStatus).includes(uuid(550)), false);
  assert.equal(Object.hasOwn(status, "reservation"), false);
});

test("計算予約だけを本人が解除でき、別の予約や配信中の処理は解除できない", async () => {
  const { env, operations, proposal, call } = await tournamentSetup();
  await loadStaticTournamentCalculation(env, playerAdmin, proposal, keys, operations);
  const token = proposal["draft-token"];
  await assert.rejects(() => releaseStaticDraftReservation(env, admin, { token }), { status: 409 });
  await assert.rejects(() => releaseStaticDraftReservation(env, playerAdmin, { token: uuid(599) }), { status: 409 });
  assert.equal((await loadStaticPublicationStatus(env, playerAdmin))["publication-reserved"], true);
  await releaseStaticDraftReservation(env, playerAdmin, { token });
  const status = await loadStaticPublicationStatus(env, playerAdmin);
  assert.equal(status.status, "published");
  assert.equal(status["publication-reserved"], false);
  assert.equal(status["error-code"], "");
  await loadStaticTournamentCalculation(env, playerAdmin, proposal, keys, operations);
  const reservation = (await call("status")).reservation;
  await call("start-upload", { owner: playerAdmin.uid, fence: reservation.fence });
  await assert.rejects(() => releaseStaticDraftReservation(env, playerAdmin, { token }), { status: 409 });
});

test("未参加選手の削除は本人の初期レートだけを除去し、他の大会・選手・履歴と採番予約を維持する", async () => {
  const { env, operations, files, creates } = await masterSetup();
  const player = { ...existingPlayer, "management-id": "0002", "player-name": "誤登録" };
  const add = { "expected-revision": 7, "draft-token": uuid(910), "player-id": "0002" };
  await publishStaticPlayer(env, playerAdmin, add, keys, async () => ({ player, token: add["draft-token"], "base-player-key": "" }), true, operations);
  const before = new Map(files());
  const input = { ...add, "expected-revision": 8, "draft-token": uuid(911) };
  const draft = async () => ({ player: null, token: input["draft-token"], "base-player-key": JSON.stringify(player) });
  let reads = 0;
  const auth = async () => (++reads, { revision: 8, "player-id": "0002", auth: null });
  await assert.rejects(() => deleteStaticPlayer(env, { uid: "other", role: "admin" }, input, keys, draft, auth, operations), { status: 403 });
  await assert.rejects(() => deleteStaticPlayer(env, playerAdmin, input, keys, async () => ({ ...(await draft()), "base-player-key": "" }), auth, operations), { status: 409 });
  await assert.rejects(() => deleteStaticPlayer(env, playerAdmin, input, keys, draft, async () => ({
    revision: 8, "player-id": "0002", auth: { "login-id": "assigned", "firebase-uid": "" },
  }), operations), { status: 409 });
  assert.equal(creates(), 1);
  const result = await deleteStaticPlayer(env, playerAdmin, input, keys, draft, auth, operations);
  assert.equal(result.revision, 9);
  assert.equal(reads, 2);
  assert.deepEqual(JSON.parse(files().get(PLAYERS)).players, publicPlayers.players);
  assert.deepEqual(JSON.parse(files().get(RATING)).players, { "0001": { rating: 1710, deviation: 100, volatility: 0.06 } });
  const state = await openAdminAsset(STATE, files().get(STATE), keys);
  assert.deepEqual(state["retired-player-ids"], ["0002"]);
  assert.deepEqual(state["calculation-players"], attrs);
  assert.equal(JSON.parse(files().get(INDEX))["player-id-floor"], 2);
  for (const path of [TOURNAMENT, HISTORY, PARTS, BATTLE_INDEX]) assert.equal(files().get(path), before.get(path));
  const reused = { ...add, "expected-revision": 9, "draft-token": uuid(912) };
  await assert.rejects(() => publishStaticPlayer(env, playerAdmin, reused, keys, async () => ({ player, token: reused["draft-token"], "base-player-key": "" }), true, operations), { status: 409 });
  assert.equal(creates(), 2);
});

test("大会参加済み選手はログイン未登録でも削除不可", async () => {
  const { env, operations, creates } = await masterSetup();
  const input = { "expected-revision": 7, "draft-token": uuid(913), "player-id": "0001" };
  await assert.rejects(() => deleteStaticPlayer(env, playerAdmin, input, keys, async () => ({
    player: null, token: input["draft-token"], "base-player-key": JSON.stringify(existingPlayer),
  }), async () => { throw new Error("認証の読取すら不要"); }, operations), /過去大会への参加履歴/);
  assert.equal(creates(), 0);
});

test("公開直前にログイン登録が見つかった場合は配信を切り替えない", async () => {
  const { env, operations, files, call } = await masterSetup();
  const player = { ...existingPlayer, "management-id": "0002" };
  const add = { "expected-revision": 7, "draft-token": uuid(914), "player-id": "0002" };
  await publishStaticPlayer(env, playerAdmin, add, keys, async () => ({ player, token: add["draft-token"], "base-player-key": "" }), true, operations);
  const before = new Map(files());
  const input = { ...add, "expected-revision": 8, "draft-token": uuid(915) };
  let reads = 0;
  await assert.rejects(() => deleteStaticPlayer(env, playerAdmin, input, keys,
    async () => ({ player: null, token: input["draft-token"], "base-player-key": JSON.stringify(player) }),
    async () => ({ revision: 8, "player-id": "0002", auth: ++reads === 1 ? null : { "login-id": "assigned" } }), operations), /ログイン登録済み/);
  assert.deepEqual(files(), before);
  assert.equal((await call("status")).revision, 8);
});

test("過去の一括初期化履歴に初期値だけ存在する未参加選手は、他選手の履歴を保持して削除できる", async () => {
  const player = { ...existingPlayer, "management-id": "0002", "player-name": "未参加", "is-anonymous": false };
  const { env, operations, files } = await masterSetup([], player);
  const before = await openAdminAsset(HISTORY, files().get(HISTORY), keys);
  const input = { "expected-revision": 7, "draft-token": uuid(916), "player-id": "0002" };
  await deleteStaticPlayer(env, playerAdmin, input, keys,
    async () => ({ player: null, token: input["draft-token"], "base-player-key": JSON.stringify(player) }),
    async () => ({ revision: 7, "player-id": "0002", auth: null }), operations);
  const expected = structuredClone(before);
  delete expected.checkpoints[0].players["0002"];
  assert.deepEqual(await openAdminAsset(HISTORY, files().get(HISTORY), keys), expected);
});
