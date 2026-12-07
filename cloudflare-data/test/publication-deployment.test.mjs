import test from "node:test";
import assert from "node:assert/strict";
import { deployPublication } from "../legacy/publication-deployment.mjs";
import { readPublicationHead, stagePublication, updatePublicationState } from "../legacy/publication-store.mjs";

const config = { accountId: "a".repeat(32), apiToken: "test-token" };
const currentKey = "preview/publications/current.json";
const candidateKey = "preview/publications/candidates/test.json";
const prepared = { versionId: "new-version", previousVersionId: "old-version", previousDeploymentId: "old-deployment" };

function createBucket() {
  // 条件付きPUTを実際のR2と同じ成功・失敗条件で模擬します。
  const objects = new Map([
    [currentKey, { etag: "1", text: JSON.stringify({ revision: 2, "candidate-key": candidateKey, status: "staged", "published-revision": 1 }) }],
    [candidateKey, { etag: "2", text: JSON.stringify({ revision: 2, files: { "/data/players.json": "{}" } }) }],
  ]);
  let sequence = 2;
  return {
    async get(key) {
      const object = objects.get(key);
      if (!object) return null;
      return { etag: object.etag, async json() { return JSON.parse(object.text); } };
    },
    async put(key, text, options = {}) {
      const existing = objects.get(key);
      const condition = options.onlyIf;
      if (condition?.etagMatches && existing?.etag !== condition.etagMatches) return null;
      if (condition?.etagDoesNotMatch === "*" && existing) return null;
      const object = { etag: String(++sequence), text };
      objects.set(key, object);
      return object;
    },
  };
}

function createOperations() {
  const state = { creates: 0, activations: 0, activeVersion: "old-version" };
  return {
    state,
    async create() { state.creates++; return prepared; },
    async activate(_config, _prepared, _fetcher, beforeSwitch = async () => {}) {
      await beforeSwitch();
      state.activations++; state.activeVersion = prepared.versionId;
    },
    async active() { return { versionId: state.activeVersion, deploymentId: "new-deployment" }; },
  };
}

test("公開済みの番号は配信確認後だけ更新され、再実行しても重複配信しない", async () => {
  const bucket = createBucket();
  const operations = createOperations();
  const result = await deployPublication(bucket, config, 2, operations);
  assert.equal(result.status, "published");
  assert.equal(result["published-revision"], 2);
  const second = await deployPublication(bucket, config, 2, operations);
  assert.equal(second.status, "published");
  assert.equal(operations.state.creates, 1);
  assert.equal(operations.state.activations, 1);
});

test("ファイル準備の失敗後は旧公開番号を保持し再試行できる", async () => {
  const bucket = createBucket();
  const operations = createOperations();
  const failed = await deployPublication(bucket, config, 2, {
    ...operations, async create() { throw new Error("upload failed"); },
  });
  assert.equal(failed.status, "failed");
  assert.equal(failed["published-revision"], 1);
  assert.equal(operations.state.activations, 0);
  assert.equal((await deployPublication(bucket, config, 2, operations)).status, "published");
});

test("配信応答が失われた場合は保存済みバージョンで再確認する", async () => {
  const bucket = createBucket();
  const operations = createOperations();
  const uncertain = await deployPublication(bucket, config, 2, {
    ...operations,
    async activate(...args) { await operations.activate(...args); throw new Error("response lost"); },
  });
  assert.equal(uncertain.status, "activation-uncertain");
  assert.equal(uncertain["published-revision"], 1);
  assert.deepEqual((await readPublicationHead(bucket)).record["prepared-version"], prepared);
  await assert.rejects(() => stagePublication(bucket, 2, {}), { name: "PublicationConflictError" });
  const recovered = await deployPublication(bucket, config, 2, {
    ...operations,
    async activate() { assert.fail("復旧時は配信要求を再送しない"); },
  });
  assert.equal(recovered.status, "published");
  assert.equal(operations.state.creates, 1);
  assert.equal(operations.state.activations, 1);
});

test("公開中は別の配信と新しい候補確定を拒否する", async () => {
  const bucket = createBucket();
  const operations = createOperations();
  let release;
  let entered;
  const gate = new Promise(resolve => { release = resolve; });
  const ready = new Promise(resolve => { entered = resolve; });
  const running = deployPublication(bucket, config, 2, {
    ...operations, async create() { entered(); await gate; return operations.create(); },
  });
  await ready;
  try {
    await assert.rejects(() => deployPublication(bucket, config, 2, operations), { name: "PublicationBusyError" });
    await assert.rejects(() => stagePublication(bucket, 2, {}), { name: "PublicationConflictError" });
  } finally {
    release();
    await running;
  }
});

test("配信確認が一致しなければ公開済みにしない", async () => {
  const bucket = createBucket();
  const operations = createOperations();
  const result = await deployPublication(bucket, config, 2, {
    ...operations, async active() { return { versionId: "old-version" }; },
  });
  assert.equal(result.status, "activation-uncertain");
  assert.equal(result["published-revision"], 1);
});


test("期限切れアップロードを再取得し、旧実行は配信切り替えに進めない", async () => {
  const bucket = createBucket();
  const operations = createOperations();
  let release;
  let entered;
  const gate = new Promise(resolve => { release = resolve; });
  const ready = new Promise(resolve => { entered = resolve; });
  const running = deployPublication(bucket, config, 2, {
    ...operations, async create() { entered(); await gate; return operations.create(); },
  });
  // 旧実行が外部アップロード中に停止した状態を再現します。
  const oldResult = assert.rejects(running, { name: "PublicationConflictError" });
  await ready;
  try {
    const head = await readPublicationHead(bucket);
    await updatePublicationState(bucket, head, { "deployment-lease-until": Date.now() - 1 });
    const recovered = await deployPublication(bucket, config, 2, operations);
    assert.equal(recovered.status, "published");
  } finally {
    release();
    await oldResult;
  }
  assert.equal(operations.state.activations, 1);
  assert.equal((await readPublicationHead(bucket)).status, "published");
});

test("期限切れ切り替えの結果が一致していれば照合だけで公開済みにする", async () => {
  const bucket = createBucket();
  const operations = createOperations();
  await updatePublicationState(bucket, await readPublicationHead(bucket), {
    status: "publishing", phase: "activation", "prepared-version": prepared,
    "deployment-lease-until": Date.now() - 1,
    "scoped-publisher-uid": "owner", "draft-token": "fixed", "draft-target-id": "event",
  });
  operations.state.activeVersion = prepared.versionId;
  const result = await deployPublication(bucket, config, 2, operations);
  assert.equal(result.status, "published");
  assert.equal(operations.state.creates, 0);
  assert.equal(operations.state.activations, 0);
  assert.equal((await readPublicationHead(bucket)).record["published-draft-receipts"].owner["draft-token"], "fixed");
});

test("切り替え結果が未確認なら公開番号を維持し、外部切り替えを再送しない", async () => {
  const bucket = createBucket();
  const operations = createOperations();
  await updatePublicationState(bucket, await readPublicationHead(bucket), {
    status: "publishing", phase: "activation", "prepared-version": prepared,
    "deployment-lease-until": Date.now() - 1,
  });
  const result = await deployPublication(bucket, config, 2, operations);
  assert.equal(result.status, "activation-uncertain");
  assert.equal(result["published-revision"], 1);
  await deployPublication(bucket, config, 2, operations);
  assert.equal(operations.state.creates, 0);
  assert.equal(operations.state.activations, 0);
  await assert.rejects(() => stagePublication(bucket, 2, {}), { name: "PublicationConflictError" });
});

test("期限のない旧配信中ロックは自動的に奪わない", async () => {
  const bucket = createBucket();
  const operations = createOperations();
  await updatePublicationState(bucket, await readPublicationHead(bucket), { status: "publishing", phase: "upload" });
  await assert.rejects(() => deployPublication(bucket, config, 2, operations), { name: "PublicationBusyError" });
  assert.equal(operations.state.creates, 0);
});


test("配信事前確認の失敗は旧公開を保ち、途中成果を破棄して最初から再実行する", async () => {
  const bucket = createBucket();
  const operations = createOperations();
  const failed = await deployPublication(bucket, config, 2, {
    ...operations, async activate() { throw new Error("preflight failed"); },
  });
  assert.equal(failed.status, "failed");
  assert.equal(failed["published-revision"], 1);
  const head = await readPublicationHead(bucket);
  assert.equal(head.record["prepared-version"], null);
  assert.equal(operations.state.activations, 0);
  const recovered = await deployPublication(bucket, config, 2, operations);
  assert.equal(recovered.status, "published");
  assert.equal(operations.state.creates, 2);
  assert.equal(operations.state.activations, 1);
});

test("切り替え準備直後の異常終了は期限後に同じ候補から再準備する", async () => {
  const bucket = createBucket();
  const operations = createOperations();
  await updatePublicationState(bucket, await readPublicationHead(bucket), {
    status: "publishing", phase: "activation-ready", "prepared-version": prepared,
    "deployment-lease-until": Date.now() - 1,
  });
  const recovered = await deployPublication(bucket, config, 2, operations);
  assert.equal(recovered.status, "published");
  assert.equal(operations.state.creates, 1);
  assert.equal(operations.state.activations, 1);
});
