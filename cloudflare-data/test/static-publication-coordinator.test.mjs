import test from "node:test";
import assert from "node:assert/strict";
import { handleAdminRoutes } from "../routes/admin-routes.mjs";
import { respondWorkerError } from "../routes/worker-http.mjs";
import { CoordinatorError, PublicationCoordinator, callPublicationCoordinator, transitionPublication } from "../publication/static-publication-coordinator.mjs";
import { reserveStaticPublication, runStaticPublication, reconcileStaticPublication } from "../publication/static-publication-runner.mjs";
import { MIGRATION_CONFIRMATION, publishInitialStaticMigration } from "../legacy/static-initial-publication.mjs";
import { verifyConfirmedStaticAssets } from "../publication/static-asset-verification.mjs";
import { prepareStaticCatalog } from "../storage/static-data-catalog.mjs";
import { releaseStaticDraftReservation, reserveStaticDraft } from "../publication/static-publication-status.mjs";
import { readStaticCodeBase, publishStaticCode, codeUpdateMessage, readStaticCodeReceipt, reconcileStaticCode } from "../operations/static-code-publication.mjs";

const base = { versionId: "00000000-0000-4000-8000-000000000001", deploymentId: "00000000-0000-4000-8000-000000000002" };
const next = { versionId: "00000000-0000-4000-8000-000000000003", deploymentId: "00000000-0000-4000-8000-000000000004" };
const tokenA = "00000000-0000-4000-8000-000000000005";
const tokenB = "00000000-0000-4000-8000-000000000006";
const config = {};
const files = { catalog: { revision: 8 }, "catalog-digest": "a".repeat(64) };
const prepared = { versionId: next.versionId, previousVersionId: base.versionId, previousDeploymentId: base.deploymentId };

// SQLiteのトランザクションとDOの単一IDを模擬します。外部サービスには接続しません。
function setup() {
  const data = new Map();
  let tail = Promise.resolve();
  const storage = {
    transaction(callback) {
      const work = tail.then(async () => {
        const draft = new Map(data);
        const result = await callback({
          async get(key) { return structuredClone(draft.get(key)); },
          async put(key, value) { draft.set(key, structuredClone(value)); },
        });
        data.clear();
        for (const [key, value] of draft) data.set(key, value);
        return result;
      });
      tail = work.catch(() => {});
      return work;
    },
  };
  const namespace = {
    idFromName(name) { assert.equal(name, "static-assets-publication"); return name; },
    get() { return { fetch(url, options) { return new PublicationCoordinator({ storage }).fetch(new Request(url, options)); } }; },
  };
  const call = (action, input) => callPublicationCoordinator(namespace, action, input);
  return { namespace, call, data, storage };
}

test("内部の状態照会は一時的な保存先の停止を503で返し、復旧後は同じ状態を読める", async () => {
  const { call, storage } = setup();
  const initial = await call("initialize", { revision: 7, active: base });
  const coordinator = new PublicationCoordinator({ storage });
  const read = () => coordinator.fetch(new Request("https://local.example.test/transition", {
    method: "POST", body: JSON.stringify({ action: "status" }),
  }));
  const ready = await read();
  assert.equal(ready.status, 200);
  assert.deepEqual(await ready.json(), initial);

  const transaction = storage.transaction;
  storage.transaction = async () => { throw new Error("合成の一時停止"); };
  const message = "公開状態を更新できません。";
  const unavailable = await read();
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { error: message });
  await assert.rejects(call("status"), error =>
    error instanceof CoordinatorError && error.status === 503 && error.message === message);

  storage.transaction = transaction;
  assert.deepEqual(await call("status"), initial);
});

test("異なる利用者の同時予約は一方だけ成功する", async () => {
  const { call } = setup();
  await call("initialize", { revision: 7, active: base });
  const results = await Promise.allSettled([
    call("reserve", { owner: "a", token: tokenA, revision: 7, active: base }),
    call("reserve", { owner: "b", token: tokenB, revision: 7, active: base }),
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(results.filter(result => result.status === "rejected").length, 1);
  const state = await call("status");
  assert.equal(state.reservation.owner, "a");
  const repeated = await call("reserve", { owner: "a", token: tokenA, revision: 7, active: base });
  assert.equal(repeated.reservation.fence, state.reservation.fence);
});

test("期限切れの予約は新しいフェンスで再取得し、古い実行者を拒否する", async () => {
  const { call, data } = setup();
  await call("initialize", { revision: 7, active: base });
  const first = await call("reserve", { owner: "a", token: tokenA, revision: 7, active: base });
  data.get("publication-state").reservation["expires-at"] = 0;
  const second = await call("reserve", { owner: "b", token: tokenB, revision: 7, active: base });
  assert.notEqual(first.reservation.fence, second.reservation.fence);
  await assert.rejects(() => call("start-upload", { owner: "a", fence: first.reservation.fence }), { status: 409 });
  assert.equal((await call("status")).reservation.owner, "b");
});

test("公開完了後は前のリビジョンを拒否し、JSONをDOへ保存しない", async () => {
  const { namespace, call, data } = setup();
  await call("initialize", { revision: 7, active: base });
  let active = base;
  const operations = {
    async active() { return active; },
    async create(_config, received, revision) { assert.equal(received, files); assert.equal(revision, 8); return prepared; },
    async activate(_config, _prepared, _fetcher, beforeSwitch) {
      await beforeSwitch();
      assert.equal((await call("status")).reservation.phase, "activation");
      active = next;
    },
  };
  const reserved = await reserveStaticPublication(namespace, config, "a", tokenA, 7, operations);
  const result = await runStaticPublication(namespace, config, reserved.reservation, files, operations);
  assert.equal(result.revision, 8);
  assert.deepEqual(result.active, next);
  assert.equal(result["catalog-digest"], files["catalog-digest"]);
  assert.equal(result.reservation, null);
  assert.deepEqual(result["last-receipt"], { owner: "a", token: tokenA, revision: 8 });
  assert.deepEqual([...data.keys()], ["publication-state"]);
  assert.equal(Object.hasOwn(data.get("publication-state"), "files"), false);
  await assert.rejects(() => reserveStaticPublication(namespace, config, "b", tokenB, 7, operations), { status: 409 });
  const later = await reserveStaticPublication(namespace, config, "b", tokenB, 8, operations);
  assert.equal(later.reservation.owner, "b");
});

test("アップロードの失敗は予約を解除して最初から再実行できる", async () => {
  const { namespace, call } = setup();
  await call("initialize", { revision: 7, active: base });
  const operations = { async active() { return base; }, async create() { throw new Error("upload failed"); } };
  const reserved = await reserveStaticPublication(namespace, config, "a", tokenA, 7, operations);
  await assert.rejects(() => runStaticPublication(namespace, config, reserved.reservation, files, operations), /upload failed/);
  assert.equal((await call("status")).reservation, null);
  assert.equal((await call("status")).revision, 7);
  await reserveStaticPublication(namespace, config, "b", tokenB, 7, operations);
});

test("切り替え結果の応答喪失は再POSTせず、実配信版照合だけで確定する", async () => {
  const { namespace, call } = setup();
  await call("initialize", { revision: 7, active: base });
  let active = base;
  let activationCount = 0;
  const operations = {
    async active() { return active; },
    async create() { return prepared; },
    async activate(_config, _prepared, _fetcher, beforeSwitch) {
      await beforeSwitch();
      activationCount++;
      throw new Error("response lost");
    },
  };
  const reserved = await reserveStaticPublication(namespace, config, "a", tokenA, 7, operations);
  await assert.rejects(() => runStaticPublication(namespace, config, reserved.reservation, files, operations), { status: 503 });
  await assert.rejects(() => call("release", { owner: "a", fence: reserved.reservation.fence }), { status: 409 });
  await assert.rejects(() => reserveStaticPublication(namespace, config, "b", tokenB, 7, operations), { status: 409 });
  await assert.rejects(() => reconcileStaticPublication(namespace, config, operations), { status: 503 });
  active = next;
  const confirmed = await reconcileStaticPublication(namespace, config, operations);
  assert.equal(confirmed.revision, 8);
  assert.equal(confirmed.reservation, null);
  assert.equal(activationCount, 1);
});

test("外部デプロイで基準版が変わった場合は予約・確定を拒否する", async () => {
  const { call } = setup();
  await call("initialize", { revision: 7, active: base });
  await assert.rejects(() => call("reserve", { owner: "a", token: tokenA, revision: 7, active: next }), { status: 409 });
  const reserved = await call("reserve", { owner: "a", token: tokenA, revision: 7, active: base });
  const input = { owner: "a", fence: reserved.reservation.fence };
  await call("start-upload", input);
  await assert.rejects(() => call("prepare", { ...input, prepared: { ...prepared, previousDeploymentId: next.deploymentId }, "catalog-digest": files["catalog-digest"] }), { status: 409 });
  assert.equal((await call("status")).revision, 7);
});


// 初回配信でも通常更新と同じDOを使用し、外部サービスには接続しません。
async function migrationSetup() {
  const { namespace, call } = setup();
  const plan = await prepareStaticCatalog(undefined, undefined, 8, { "/data/players.json": '{"players":[]}' });
  const digest = "b".repeat(64);
  let active = base;
  let createCount = 0;
  let verifyCount = 0;
  const assets = new Map();
  const env = { STATIC_MIGRATION_FREEZE: "true", PUBLICATION_COORDINATOR: namespace,
    STATIC_ASSETS: { async fetch(request) {
      const path = new URL(request.url).pathname;
      return assets.has(path) ? new Response(assets.get(path)) : new Response(null, { status: 404 });
    } },
  };
  const input = { "expected-revision": 7, "migration-token": tokenA, "source-digest": digest,
    "expected-active": base, confirmation: MIGRATION_CONFIRMATION };
  const admin = { uid: "super", role: "super-admin" };
  const load = async () => ({ "source-digest": digest, prepared: plan, async verifySource() { verifyCount++; } });
  const operations = {
    async active() { return active; },
    async create(_config, received, revision) {
      createCount++;
      assert.equal(received, plan);
      assert.equal(revision, 8);
      return prepared;
    },
    async activate(_config, _prepared, _fetcher, beforeSwitch) {
      await beforeSwitch();
      for (const [path, entry] of Object.entries(plan.manifest)) {
        assets.set(path, Buffer.from(await plan.get(entry.hash), "base64").toString("utf8"));
      }
      active = next;
    },
  };
  return { call, env, input, admin, load, operations, assets, creates: () => createCount, verifies: () => verifyCount };
}

test("初回配信は凍結・承認・移行元ハッシュ・基準配信版を必須にし、成功後の再移行を拒否する", async () => {
  const { call, env, input, admin, load, operations, assets, creates, verifies } = await migrationSetup();
  await assert.rejects(() => publishInitialStaticMigration({ ...env, STATIC_MIGRATION_FREEZE: "" }, admin, input, load, operations), { status: 409 });
  await assert.rejects(() => publishInitialStaticMigration(env, { uid: "normal", role: "admin" }, input, load, operations), { status: 403 });
  await assert.rejects(() => publishInitialStaticMigration(env, admin, { ...input, confirmation: "" }, load, operations), { status: 400 });
  await assert.rejects(() => publishInitialStaticMigration(env, admin, { ...input, "source-digest": "c".repeat(64) }, load, operations), { status: 409 });
  await assert.rejects(() => publishInitialStaticMigration(env, admin, { ...input, "expected-active": next }, load, operations), { status: 409 });
  assert.equal(await call("status"), null);
  const result = await publishInitialStaticMigration(env, admin, input, load, operations);
  assert.equal(result.revision, 8);
  assert.equal(result.status, "published");
  assert.equal(creates(), 1);
  assert.equal(verifies(), 1);
  assert.equal((await verifyConfirmedStaticAssets(env, admin, 8, operations)).status, "verified");
  assets.set("/data/players.json", '{"players":["changed"]}');
  await assert.rejects(() => verifyConfirmedStaticAssets(env, admin, 8, operations), /一致/);
  await assert.rejects(() => publishInitialStaticMigration(env, admin, input, load, operations), { status: 409 });
  assert.equal(creates(), 1);
});

test("配信直前の移行元変更は切替を止め、初期化途中の通常公開を拒否する", async () => {
  const { call, env, input, admin, load, operations } = await migrationSetup();
  const changed = async () => ({ ...await load(), async verifySource() { throw new Error("移行元が変更されました。"); } });
  await assert.rejects(() => publishInitialStaticMigration(env, admin, input, changed, operations), /変更/);
  const state = await call("status");
  assert.equal(state.revision, 7);
  assert.equal(state["catalog-digest"], null);
  assert.equal(state.reservation, null);
  await assert.rejects(() => reserveStaticDraft(env, admin, { "expected-revision": 7, token: tokenB }, operations), { status: 503 });
  assert.equal((await publishInitialStaticMigration(env, admin, input, load, operations)).revision, 8);
});

test("初回配信応答喪失時は通常更新と同様に照合だけで復元する", async () => {
  const { call, env, input, admin, load, operations, creates } = await migrationSetup();
  const failing = { ...operations, async activate(...args) { await operations.activate(...args); throw new Error("response lost"); } };
  await assert.rejects(() => publishInitialStaticMigration(env, admin, input, load, failing), { status: 503 });
  assert.equal((await call("status")).reservation.phase, "activation");
  await assert.rejects(() => publishInitialStaticMigration(env, admin, input, load, operations), { status: 409 });
  const confirmed = await reconcileStaticPublication(env.PUBLICATION_COORDINATOR, {}, operations);
  assert.equal(confirmed.revision, 8);
  assert.equal(creates(), 1);
  assert.equal((await verifyConfirmedStaticAssets(env, admin, 8, operations)).status, "verified");
});


const codeKey = Buffer.alloc(32, 19);
const codeBundle = Buffer.from("export default {fetch(){return new Response('ok')}}").toString("base64");
async function signCode(input) {
  const key = await crypto.subtle.importKey("raw", codeKey, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return { ...input, signature: Buffer.from(await crypto.subtle.sign("HMAC", key, codeUpdateMessage(input))).toString("hex") };
}

/** 既存のデータ公開を一度確定し、その後にコードだけを更新する環境を再現します。 */
async function codeSetup() {
  const { call, namespace } = setup();
  const plan = await prepareStaticCatalog(undefined, undefined, 7, { "/data/players.json": '{"players":[]}' });
  const assets = new Map(await Promise.all(Object.entries(plan.manifest).map(async ([path, entry]) =>
    [path, Buffer.from(await plan.get(entry.hash), "base64").toString("utf8")])));
  const env = { PUBLICATION_COORDINATOR: namespace, STATIC_CODE_UPDATE_KEY: codeKey.toString("base64"),
    STATIC_ASSETS: { async fetch(request) {
      const path = new URL(request.url).pathname;
      return assets.has(path) ? new Response(assets.get(path)) : new Response(null, { status: 404 });
    } },
  };
  await call("initialize", { revision: 7, active: base, "catalog-digest": plan["catalog-digest"] });
  const admin = { uid: "super", role: "super-admin" };
  const owner = "other-admin";
  const dataReservation = (await call("reserve", { owner, token: tokenB, revision: 7, active: base })).reservation;
  const dataInput = { owner, fence: dataReservation.fence };
  await call("bind-target", { ...dataInput, "draft-target-id": "old-tournament" });
  await call("start-upload", dataInput);
  // 直近のデータ公開成功記録を持つ状態を作成します。
  const dataPlan = await prepareStaticCatalog(env.STATIC_ASSETS, plan.catalog, 8, { "/data/players.json": '{"players":["new"]}' });
  await call("prepare", { ...dataInput, prepared, "catalog-digest": dataPlan["catalog-digest"] });
  await call("begin-activation", dataInput);
  await call("complete", { ...dataInput, active: next });
  for (const [path, entry] of Object.entries(dataPlan.manifest)) assets.set(path, Buffer.from(await dataPlan.get(entry.hash), "base64").toString("utf8"));
  let active = next;
  const newActive = { versionId: "00000000-0000-4000-8000-000000000071", deploymentId: "00000000-0000-4000-8000-000000000072" };
  let creates = 0;
  const operations = {
    async active() { return active; },
    async create(_config, preserved, revision, code) {
      creates++;
      assert.equal(code, codeBundle);
      assert.equal(revision, 8);
      assert.deepEqual(preserved.manifest, dataPlan.manifest);
      for (const [path, entry] of Object.entries(preserved.manifest)) {
        assert.equal(Buffer.from(await preserved.get(entry.hash), "base64").toString("utf8"), assets.get(path));
      }
      return { versionId: newActive.versionId, previousVersionId: active.versionId, previousDeploymentId: active.deploymentId };
    },
    async activate(_config, _prepared, _fetcher, beforeSwitch) { await beforeSwitch(); active = newActive; },
  };
  const input = await signCode({ ...await readStaticCodeBase(env, admin, operations), "update-token": tokenA, code: codeBundle });
  return { call, env, admin, input, operations, assets, newActive, creates: () => creates, owner };
}

test("コード更新は全JSON・公開リビジョン・確定記録を維持し、署名済みの古い要求を再実行しない", async () => {
  const { env, admin, input, operations, call, assets, newActive, creates, owner } = await codeSetup();
  const before = await call("status");
  const beforeReceipt = await call("status-for-owner", { owner });
  const beforeAssets = new Map(assets);
  const result = await publishStaticCode(env, admin, input, operations);
  assert.equal(result.revision, 8);
  assert.deepEqual(result.active, newActive);
  assert.equal(result["catalog-digest"], before["catalog-digest"]);
  assert.deepEqual(assets, beforeAssets);
  const after = await call("status");
  assert.deepEqual(after["last-receipt"], before["last-receipt"]);
  assert.deepEqual((await call("status-for-owner", { owner })).receipt, beforeReceipt.receipt);
  assert.equal(after.reservation, null);
  assert.deepEqual(await readStaticCodeReceipt(env, admin, input["update-token"]), result);
  await assert.rejects(() => readStaticCodeReceipt(env, { uid: "another", role: "super-admin" }, input["update-token"]), { status: 404 });
  await assert.rejects(() => publishStaticCode(env, admin, input, operations), { status: 409 });
  assert.equal(creates(), 1);
});

test("不正署名・通常管理者・コード改変を拒否し、予約を取らない", async () => {
  const { env, admin, input, operations, call, creates } = await codeSetup();
  await assert.rejects(() => publishStaticCode(env, admin, { ...input, signature: "a".repeat(64) }, operations), { status: 403 });
  await assert.rejects(() => publishStaticCode(env, admin, { ...input, code: Buffer.from("evil").toString("base64") }, operations), { status: 403 });
  await assert.rejects(() => publishStaticCode(env, { uid: "normal", role: "admin" }, input, operations), { status: 403 });
  assert.equal((await call("status")).reservation, null);
  assert.equal(creates(), 0);
});

test("コード更新予約とデータ公開予約は同じトークンでも共用できない", async () => {
  const { env, admin, input, operations, call } = await codeSetup();
  const state = await call("status");
  const args = { owner: admin.uid, token: input["update-token"], revision: state.revision, active: state.active,
    "catalog-digest": state["catalog-digest"] };
  const reserved = await call("reserve-code", args);
  await assert.rejects(() => call("reserve", args), { status: 409 });
  await assert.rejects(() => call("bind-proposal", { owner: admin.uid, fence: reserved.reservation.fence, "proposal-digest": "b".repeat(64) }), { status: 409 });
  await assert.rejects(() => publishStaticCode(env, admin, input, operations), { status: 409 });
  await call("release", { owner: admin.uid, fence: reserved.reservation.fence });
  await call("reserve", args);
  await assert.rejects(() => call("reserve-code", args), { status: 409 });
});

test("コード更新の応答喪失は実配信版の照合だけで復元し、データ版を増やさない", async () => {
  const { env, admin, input, operations, call, creates } = await codeSetup();
  const before = await call("status");
  const failing = { ...operations, async activate(...args) { await operations.activate(...args); throw new Error("lost"); } };
  await assert.rejects(() => publishStaticCode(env, admin, input, failing), { status: 503 });
  const state = await call("status");
  assert.equal(state.reservation.kind, "code");
  assert.equal(state.reservation.phase, "activation");
  await assert.rejects(() => reconcileStaticCode(env, admin, tokenB, operations), { status: 409 });
  const result = await reconcileStaticCode(env, admin, input["update-token"], operations);
  const after = await call("status");
  assert.equal(result.revision, before.revision);
  assert.deepEqual(after["last-receipt"], before["last-receipt"]);
  assert.equal(result["catalog-digest"], before["catalog-digest"]);
  assert.equal(creates(), 1);
});

test("認証専用予約は通常公開・コード更新・下書き解除と排他し、公開番号を変えない", async () => {
  const { call } = setup();
  const digest = "a".repeat(64);
  await call("initialize", { revision: 7, active: base, "catalog-digest": digest });
  const input = { owner: "a", token: tokenA, revision: 7, active: base, "catalog-digest": digest };
  await assert.rejects(() => call("reserve-auth", { ...input, "catalog-digest": "b".repeat(64) }), { status: 409 });
  const reserved = await call("reserve-auth", input);
  const lock = { owner: "a", fence: reserved.reservation.fence };
  await assert.rejects(() => call("reserve", input), { status: 409 });
  await assert.rejects(() => call("reserve-code", input), { status: 409 });
  await assert.rejects(() => call("reserve-auth", input), { status: 409 });
  await assert.rejects(() => call("release-reserved", input), { status: 409 });
  for (const action of ["release", "start-upload", "bind-target", "complete"]) {
    await assert.rejects(() => call(action, lock), { status: 409 });
  }
  await call("start-auth-commit", lock);
  await assert.rejects(() => call("start-auth-commit", lock), { status: 409 });
  await call("release-auth", lock);
  const result = await call("status");
  assert.equal(result.revision, 7);
  assert.equal(result["catalog-digest"], digest);
  assert.deepEqual(result.active, base);
  assert.equal(result.reservation, null);
  assert.equal(Object.hasOwn(result, "last-receipt"), false);
  await call("reserve", input);
  await assert.rejects(() => call("reserve-auth", { ...input, owner: "b", token: tokenB }), { status: 409 });
});

test("認証確定の応答喪失後は保護期限まで予約を保持し、期限切れの処理を拒否する", () => {
  const now = 1000;
  const digest = "a".repeat(64);
  const initial = transitionPublication(undefined, "initialize", { revision: 7, active: base, "catalog-digest": digest }, now);
  const input = { owner: "a", token: tokenA, revision: 7, active: base, "catalog-digest": digest };
  const reserved = transitionPublication(initial, "reserve-auth", input, now);
  const lock = { owner: "a", fence: reserved.reservation.fence };
  const committing = transitionPublication(reserved, "start-auth-commit", lock, now + 100);
  assert.equal(committing.reservation.phase, "auth-commit");
  const expiry = committing.reservation["expires-at"];
  assert.equal(expiry - now - 100, 360000);
  assert.throws(() => transitionPublication(committing, "reserve", input, expiry - 1), { status: 409 });
  const nextState = transitionPublication(committing, "reserve", { ...input, owner: "b", token: tokenB }, expiry);
  assert.throws(() => transitionPublication(nextState, "release-auth", lock, expiry), { status: 409 });
  assert.throws(() => transitionPublication(reserved, "start-auth-commit", lock, reserved.reservation["expires-at"]), { status: 409 });
});

test("正式Firebase初回登録は同時要求でも1回だけ確定し既存状態を上書きしない", async () => {
  const { call } = setup();
  const input = { revision: 1, active: base, "catalog-digest": "a".repeat(64) };
  await assert.rejects(() => call("initialize-official", { ...input, revision: 2 }), { status: 400 });
  const results = await Promise.allSettled([call("initialize-official", input), call("initialize-official", input)]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.deepEqual(await call("status"), { ...input, reservation: null });
  await assert.rejects(() => call("initialize-official", { ...input, active: next }), { status: 409 });
  assert.deepEqual(await call("status"), { ...input, reservation: null });
});

test("他管理者の予約解除と公開対象の差し替えを拒否し、元の予約を保持する", async () => {
  const { call } = setup();
  await call("initialize", { revision: 7, active: base });
  const reserved = await call("reserve", { owner: "a", token: tokenA, revision: 7, active: base });
  const fence = reserved.reservation.fence;
  const bound = await call("bind-target", { owner: "a", fence, "draft-target-id": "tournament-a" });

  // 誤った所有者と別の対象IDでは永続状態を変更できない。
  await assert.rejects(() => call("release", { owner: "b", fence }), { status: 409 });
  await assert.rejects(() => call("bind-target", { owner: "a", fence, "draft-target-id": "tournament-b" }), { status: 409 });
  assert.deepEqual(await call("status"), bound);
});

test("公開制御の失敗本文が欠けてもHTTPステータスを保持し、自動再送しない", async () => {
  const fallback = "公開制御のエラー内容を取得できません。";
  for (const [status, body, message] of [
    [503, "<html>unavailable</html>", fallback],
    [409, "", fallback],
    [502, "null", fallback],
    [503, '{"error":42}', fallback],
    [409, '{"error":"  "}', fallback],
    [409, '{"error":"公開予約が競合しています。"}', "公開予約が競合しています。"],
  ]) {
    let calls = 0;
    const namespace = {
      idFromName: name => name,
      get: () => ({ fetch: async () => {
        calls++;
        return new Response(body, { status });
      } }),
    };
    await assert.rejects(() => callPublicationCoordinator(namespace, "status"),
      error => error instanceof CoordinatorError && error.status === status && error.message === message);
    assert.equal(calls, 1);
  }
});

test("予約・解除の公開HTTPペイロードには内部の所有者・フェンスを含めない", async () => {
  const { namespace, call } = setup();
  await call("initialize", { revision: 7, active: base, "catalog-digest": "a".repeat(64) });
  const env = { PUBLICATION_COORDINATOR: namespace };
  const admin = { uid: "synthetic", role: "admin" };
  /** @type {import("../../packages/shared/src/types/static-admin-api.ts").StaticPublicationReserveRequest} */
  const request = { "expected-revision": 7, token: tokenA };
  const result = await reserveStaticDraft(env, admin, request, { active: async () => base });
  const reserved = await call("status");
  assert.ok(Number.isFinite(result["expires-at"]));
  assert.deepEqual(result, { token: tokenA, "expires-at": reserved.reservation["expires-at"] });
  assert.deepEqual(await releaseStaticDraftReservation(env, admin, { token: tokenA }), { status: "released" });
  assert.equal((await call("status")).reservation, null);
});

test("管理の予約・解除でDO通信例外を固定し、再送せず業務応答と元のHTTP分類を維持する", async t => {
  const admin = { uid: "admin" };
  const uncertain = "公開予約の処理結果を確認できません。公開状態を確認してください。";
  const calls = [];
  t.mock.method(globalThis, "fetch", async () => {
    calls.push("active");
    return Response.json({ success: true, result: { deployments: [
      { id: base.deploymentId, versions: [{ version_id: base.versionId, percentage: 100 }] },
    ] } });
  });
  for (const [route, target, failure, status, message] of [
    ["reserve", "status", new Error("private"), 401, "公開状態を取得できません。"],
    ["reserve", "reserve", new Error("private"), 401, uncertain],
    ["release", "release-reserved", new Error("private確認"), 400, uncertain],
    ["release", "release-reserved", new SyntaxError("private"), 400, "JSONの形式が不正です。"],
    ["reserve", "reserve", null, 409, "予約が競合しました。"],
  ]) {
    calls.length = 0;
    const stub = { async fetch(_, options) {
      const { action } = JSON.parse(options.body);
      calls.push(action);
      if (action !== target) return Response.json({ "catalog-digest": files["catalog-digest"] });
      if (failure) throw failure;
      return Response.json({ error: message }, { status });
    } };
    const env = { CF_ACCOUNT_ID: "a".repeat(32), CF_API_TOKEN: "synthetic",
      PUBLICATION_COORDINATOR: { idFromName: name => name, get: () => stub } };
    const url = new URL("https://example.invalid/api/preview/static/" + route);
    const request = new Request(url, { method: "POST", body: JSON.stringify(
      route === "reserve" ? { token: tokenA, "expected-revision": 7 } : { token: tokenA },
    ) });
    const response = await handleAdminRoutes(request, env, url, admin, "synthetic")
      .catch(error => respondWorkerError(request, env, error));
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error: message });
    assert.deepEqual(calls, target === "reserve" ? ["status", "active", "reserve"] : [target]);
  }
});
