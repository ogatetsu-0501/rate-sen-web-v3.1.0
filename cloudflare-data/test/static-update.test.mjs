import test from "node:test";
import assert from "node:assert/strict";
import { PublicationCoordinator, callPublicationCoordinator } from "../static-publication-coordinator.mjs";
import { prepareStaticCatalog, CATALOG_PATH } from "../static-data-catalog.mjs";
import { buildStaticBattleChanges, publishStaticBattleBatch, BATTLE_INDEX } from "../static-battle-analysis.mjs";
import { publishStaticNotice } from "../static-notice-publication.mjs";
import { reconcileStaticUpdate } from "../static-update.mjs";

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
async function setup() {
  const initial = await prepareStaticCatalog(undefined, undefined, 7, {
    ...await buildStaticBattleChanges([], keys),
    [INDEX]: JSON.stringify({ version: 2, "publish-revision": 7, tournaments: [] }),
    [RATING]: '{"players":{}}', [NOTICE]: '{"notices":[]}',
  });
  let files = new Map();
  let active = version(7);
  let prepared;
  let state;
  let tail = Promise.resolve();
  const storage = { transaction(callback) {
    const work = tail.then(async () => {
      let draft = structuredClone(state);
      const value = await callback({ async get() { return structuredClone(draft); }, async put(_key, next) { draft = structuredClone(next); } });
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
  const first = await publishStaticBattleBatch(env, "user", batch(101), keys, operations);
  assert.equal(first.revision, 8);
  assert.equal(first.reused, false);
  const result = await publishStaticBattleBatch(env, "user", batch(102), keys, operations);
  assert.equal(result.revision, 9);
  const index = JSON.parse(files().get(BATTLE_INDEX));
  assert.equal(index.batches.length, 2);
  assert.equal(files().get(RATING), '{"players":{}}');
  assert.equal(files().get(NOTICE), '{"notices":[]}');
  assert.equal(JSON.parse(files().get(INDEX))["publish-revision"], 9);
  assert.equal(JSON.parse(files().get(CATALOG_PATH)).revision, 9);
  const reused = await publishStaticBattleBatch(env, "user", batch(101), keys, operations);
  assert.equal(reused.reused, true);
  assert.equal(reused.revision, 9);
  assert.equal(creates(), 2);
  const changed = batch(101);
  changed.events[49].finish = "burst";
  await assert.rejects(() => publishStaticBattleBatch(env, "user", changed, keys, operations), { status: 409 });
  await assert.rejects(() => publishStaticBattleBatch(env, "other", batch(101), keys, operations), { status: 400 });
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
