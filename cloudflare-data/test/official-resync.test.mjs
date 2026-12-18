import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { sealAdminAsset } from "../admin/static-admin-crypto.mjs";
import { transitionPublication, callPublicationCoordinator } from "../publication/static-publication-coordinator.mjs";
import { prepareOfficialResync, officialResyncMessage, OFFICIAL_RESYNC_CONFIRMATION } from "../operations/official-resync-package.mjs";
import { publishOfficialResync, reconcileOfficialResync, readOfficialResyncReceipt } from "../operations/official-resync.mjs";
import { planOfficialResync, applyOfficialResync, verifyOfficialResync } from "../official-resync-cli.mjs";

const active = { versionId: "00000000-0000-4000-8000-000000000001", deploymentId: "00000000-0000-4000-8000-000000000002" };
const next = { versionId: "00000000-0000-4000-8000-000000000003", deploymentId: "00000000-0000-4000-8000-000000000004" };
const key = Buffer.alloc(32, 5).toString("base64");
const keys = { "active-key-id": "admin", keys: { admin: Buffer.alloc(32, 6).toString("base64") } };
const admin = { uid: "super", role: "super-admin" };
const now = Date.parse("2026-12-02T00:00:00Z");
const INDEX = "/data/tournaments/index.json";
const PLAYER = "/data/players.json";
const SOURCE_DIGEST = "a".repeat(64);
const UPDATE_TOKEN = "00000000-0000-4000-8000-000000000005";

async function buildChanges(revision, playerCount = 1) {
  const tournamentPath = "/data/tournaments/2026-11/t1.json";
  const changes = {
    [PLAYER]: JSON.stringify({ players: Array.from({ length: playerCount }, (_, i) => ({ "player-id": String(i + 1) })) }),
    "/data/parts.json": '{"parts":[{"part-id":"p1"}]}',
    "/data/notices.json": '{"notices":[]}', "/data/rating-state.json": "{}", "/data/statistics.json": "{}",
    [INDEX]: JSON.stringify({ version: 2, "publish-revision": revision, tournaments: [{ "tournament-id": "t1", month: "2026-11", "asset-path": tournamentPath }] }),
    [tournamentPath]: '{"public-data":{"matches":[]}}', "/data/battle-analysis/index.json": '{"version":1,"batches":[]}',
  };
  for (const path of ["/data/admin/players.json", "/data/admin/rating-history.json", "/data/admin/publication-state.json", "/data/admin/tournaments/t1.json"]) {
    changes[path] = await sealAdminAsset(path, {}, keys);
  }
  return changes;
}

function signed(input) {
  return { ...input, signature: createHmac("sha256", Buffer.from(key, "base64")).update(officialResyncMessage(input)).digest("hex") };
}

/** 合成データと外部APIのモックのみ使用します。 */
async function setup() {
  const oldChanges = await buildChanges(1);
  const old = await prepareOfficialResync(oldChanges, 1);
  const newChanges = await buildChanges(1, 2);
  const sourceCandidate = await prepareOfficialResync(newChanges, 1);
  const changes = { ...newChanges, [INDEX]: JSON.stringify({ ...JSON.parse(newChanges[INDEX]), "publish-revision": 2 }) };
  const prepared = await prepareOfficialResync(changes, 2, old.catalog);
  let state = transitionPublication(undefined, "initialize", { revision: 1, active, "catalog-digest": old["catalog-digest"] });
  let deployed = active;
  let deployedAssets = old;
  let loseResponse = false;
  let createCount = 0;
  const namespace = { idFromName: name => name, get: () => ({ async fetch(_url, options) {
    const { action, input } = JSON.parse(options.body);
    try { state = transitionPublication(state, action, input); return Response.json(state); }
    catch (error) { return Response.json({ error: error.message }, { status: error.status }); }
  } }) };
  const env = { STATIC_MIGRATION_FREEZE: "true", STATIC_CODE_UPDATE_KEY: key, PUBLICATION_COORDINATOR: namespace,
    STATIC_ASSETS: { async fetch(request) {
      const entry = deployedAssets.manifest[new URL(request.url).pathname];
      return new Response(Buffer.from(await deployedAssets.get(entry.hash), "base64").toString("utf8"));
    } } };
  const base = { "expected-revision": 1, "expected-active": active, "catalog-digest": old["catalog-digest"] };
  const input = signed({ ...base, "next-catalog-digest": prepared["catalog-digest"], "source-digest": SOURCE_DIGEST,
    "file-count": Object.keys(prepared.manifest).length, "update-token": UPDATE_TOKEN, confirmation: OFFICIAL_RESYNC_CONFIRMATION, changes });
  const operations = {
    async active() { return deployed; },
    async create(_config, assets, revision) {
      createCount++;
      assert.equal(revision, 2);
      assert.equal(assets["catalog-digest"], prepared["catalog-digest"]);
      return { versionId: next.versionId, previousVersionId: active.versionId, previousDeploymentId: active.deploymentId };
    },
    async activate(_config, _prepared, _fetcher, beforeSwitch) {
      await beforeSwitch();
      deployed = next;
      deployedAssets = prepared;
      if (loseResponse) throw new Error("lost");
    },
  };
  const backup = { report: { status: "verified", revision: 1, active, "catalog-digest": old["catalog-digest"], "file-count": Object.keys(old.manifest).length },
    catalog: old.catalog, changes: oldChanges };
  const source = { report: { status: "prepared", revision: 1, "source-digest": SOURCE_DIGEST, "catalog-digest": sourceCandidate["catalog-digest"],
    "file-count": Object.keys(sourceCandidate.manifest).length, "source-checked-at": new Date(now).toISOString() }, changes: newChanges };
  const calls = [];
  const fetcher = async (url, options) => {
    const path = new URL(url).pathname;
    calls.push({ path, method: options.method });
    if (path.endsWith("/code-update/base")) return Response.json({ "expected-revision": state.revision, "expected-active": deployed, "catalog-digest": state["catalog-digest"] });
    if (path.endsWith("/official-resync")) return Response.json(await publishOfficialResync(env, admin, JSON.parse(options.body), operations));
    if (path.endsWith("/official-resync/receipt")) return Response.json(await readOfficialResyncReceipt(env, admin, new URL(url).searchParams.get("token")));
    if (path.endsWith("/static-migration/verify")) return Response.json({ status: "verified", revision: state.revision, "catalog-digest": state["catalog-digest"], "file-count": Object.keys(deployedAssets.manifest).length });
    throw new Error("unexpected");
  };
  return { env, input, operations, backup, source, fetcher, calls, state: () => state, createCount: () => createCount, loseResponse: () => { loseResponse = true; } };
}

test("正式版同期は署名済みの完全候補をDO専用予約で配信し、通常下書き記録を作らない", async () => {
  const x = await setup();
  const receipt = await publishOfficialResync(x.env, admin, x.input, x.operations);
  assert.equal(receipt.revision, 2);
  assert.equal(receipt["catalog-digest"], x.input["next-catalog-digest"]);
  assert.equal(receipt["source-digest"], SOURCE_DIGEST);
  assert.equal(x.state().reservation, null);
  assert.ok(!Object.hasOwn(x.state(), "last-receipt"));
  assert.ok(!Object.hasOwn(x.state(), "changes"));
  assert.deepEqual(await readOfficialResyncReceipt(x.env, admin, UPDATE_TOKEN), receipt);
  await assert.rejects(() => publishOfficialResync(x.env, admin, x.input, x.operations), /基準配信版/);
  assert.equal(x.createCount(), 1);
});

test("権限・署名・候補改変・移行済み・既存ファイル消失・既存ID消失を配信前に拒否する", async () => {
  const x = await setup();
  await assert.rejects(() => publishOfficialResync(x.env, { uid: "other", role: "admin" }, x.input, x.operations));
  await assert.rejects(() => publishOfficialResync({ ...x.env, STATIC_PLAYER_AUTH_ENABLED: "true" }, admin, x.input, x.operations), /認証移行前/);
  await assert.rejects(() => publishOfficialResync(x.env, admin, { ...x.input, signature: "b".repeat(64) }, x.operations), /署名/);
  const tampered = { ...x.input.changes, [PLAYER]: '{"players":[]}' };
  await assert.rejects(() => publishOfficialResync(x.env, admin, { ...x.input, changes: tampered }, x.operations), /署名済みカタログ/);
  const candidate = await prepareOfficialResync(tampered, 2, x.backup.catalog);
  await assert.rejects(() => publishOfficialResync(x.env, admin, signed({ ...x.input, changes: tampered, "next-catalog-digest": candidate["catalog-digest"] }), x.operations), /ID消失/);
  const removed = { ...x.input.changes };
  delete removed["/data/admin/tournaments/t1.json"];
  await assert.rejects(() => prepareOfficialResync(removed, 2, x.backup.catalog), /索引/);
  const movedPath = "/data/tournaments/2026-12/t1.json";
  const oldPath = "/data/tournaments/2026-11/t1.json";
  const moved = { ...x.input.changes, [movedPath]: x.input.changes[oldPath],
    [INDEX]: JSON.stringify({ version: 2, "publish-revision": 2, tournaments: [{ "tournament-id": "t1", month: "2026-12", "asset-path": movedPath }] }) };
  delete moved[oldPath];
  await assert.rejects(() => prepareOfficialResync(moved, 2, x.backup.catalog), /既存ファイルの消失/);
  assert.equal(x.createCount(), 0);
});

test("同期予約はコード更新・通常下書きに流用せず、応答喪失後は実配信を照合する", async () => {
  const x = await setup();
  const base = { owner: admin.uid, token: UPDATE_TOKEN, revision: 1, active, "catalog-digest": x.input["catalog-digest"],
    "source-digest": SOURCE_DIGEST, "next-catalog-digest": x.input["next-catalog-digest"] };
  const reserved = await callPublicationCoordinator(x.env.PUBLICATION_COORDINATOR, "reserve-official-sync", base);
  await assert.rejects(() => callPublicationCoordinator(x.env.PUBLICATION_COORDINATOR, "reserve-code", base), /進行中/);
  await assert.rejects(() => callPublicationCoordinator(x.env.PUBLICATION_COORDINATOR, "release-reserved", base), /解除/);
  await callPublicationCoordinator(x.env.PUBLICATION_COORDINATOR, "release", { owner: admin.uid, fence: reserved.reservation.fence });
  x.loseResponse();
  await assert.rejects(() => publishOfficialResync(x.env, admin, x.input, x.operations), /照合/);
  assert.equal(x.state().reservation.phase, "activation");
  await assert.rejects(() => reconcileOfficialResync(x.env, admin, "other", x.operations), /照合待ち/);
  assert.equal((await reconcileOfficialResync(x.env, admin, UPDATE_TOKEN, x.operations)).revision, 2);
  assert.equal(x.createCount(), 1);
});

test("CLIは読み取り計画、別の新鮮な原本照合、署名配信、全件検証を順に行う", async () => {
  const x = await setup();
  const plan = await planOfficialResync("token", x.backup, x.source, undefined, x.fetcher, now);
  assert.equal(plan.status, "planned");
  assert.equal(plan["current-counts"].players, 1);
  assert.equal(plan["source-counts"].players, 2);
  assert.equal(x.calls.length, 1);
  const fresh = { ...x.source, report: { ...x.source.report, "source-checked-at": new Date(now + 1000).toISOString() } };
  await assert.rejects(() => applyOfficialResync("token", x.source, fresh, plan, key, "", x.fetcher, now + 1000), /確認文字列/);
  await assert.rejects(() => applyOfficialResync("token", x.source, fresh, plan, key, OFFICIAL_RESYNC_CONFIRMATION, x.fetcher, now + 700000), /古い/);
  await assert.rejects(() => applyOfficialResync("token", x.source, { ...fresh, report: { ...fresh.report, "source-digest": "b".repeat(64) } }, plan, key, OFFICIAL_RESYNC_CONFIRMATION, x.fetcher, now + 1000), /変更/);
  assert.equal(x.createCount(), 0);
  const result = await applyOfficialResync("token", x.source, fresh, plan, key, OFFICIAL_RESYNC_CONFIRMATION, x.fetcher, now + 1000);
  assert.equal(result.revision, 2);
  assert.equal((await verifyOfficialResync("token", plan, x.fetcher)).status, "verified");
});

test("同じ原本SHA256と基準カタログが一致する場合は公開番号を増やさない", async () => {
  const x = await setup();
  // 同一原本の別暗号文という状況を再現します。
  const source = { ...x.source, changes: x.backup.changes };
  const reference = { status: "prepared", revision: 1, "catalog-digest": x.backup.report["catalog-digest"], "source-digest": SOURCE_DIGEST };
  const plan = await planOfficialResync("token", x.backup, source, reference, x.fetcher, now);
  assert.equal(plan.status, "unchanged");
  const fresh = { ...source, report: { ...source.report, "source-checked-at": new Date(now + 1).toISOString() } };
  const result = await applyOfficialResync("token", source, fresh, plan, key, OFFICIAL_RESYNC_CONFIRMATION, x.fetcher, now + 1);
  assert.equal(result.revision, 1);
  assert.equal(result.unchanged, true);
  assert.equal(x.createCount(), 0);
});

test("同期索引は大会が1件以上あれば対戦0件を許し、両索引をそれぞれ照合する", async () => {
  const changes = await buildChanges(1);
  const battlePath = "/data/battle-analysis/index.json";
  const index = JSON.parse(changes[INDEX]);
  const prepared = await prepareOfficialResync(changes, 1);
  assert.equal(prepared.catalog.revision, 1);
  for (const [tournaments, battle] of [
    [{ ...index, tournaments: [] }, { version: 1, batches: [] }],
    [{ ...index, "publish-revision": 2 }, { version: 1, batches: [] }],
    [index, { version: 1 }],
    [{ ...index, tournaments: [] }, null],
  ]) {
    await assert.rejects(prepareOfficialResync({
      ...changes, [INDEX]: JSON.stringify(tournaments), [battlePath]: JSON.stringify(battle),
    }, 1), { message: "同期対象の索引が不正です。" });
  }
});
