import test from "node:test";
import assert from "node:assert/strict";
import { PublicationCoordinator, callPublicationCoordinator } from "../static-publication-coordinator.mjs";
import { reserveStaticPublication, runStaticPublication, reconcileStaticPublication } from "../static-publication-runner.mjs";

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
  return { namespace, call, data };
}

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
