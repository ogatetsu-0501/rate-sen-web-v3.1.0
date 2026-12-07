import { acquireDomainLocks, releaseDomainLocks } from "../legacy/publication-domain-locks.mjs";
import { hydrateDomainCandidate } from "../legacy/publication-candidate-storage.mjs";
import { reservePublication, releasePublicationReservation, PUBLICATION_RESERVATION_MS } from "../legacy/publication-reservation.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readPublicationHead, stagePublication, assertPublicationReservation, PublicationBusyError, PublicationConflictError } from "../legacy/publication-store.mjs";

// R2の条件付きPUTを模擬します。外部サービスへの通信は行いません。
function createBucket() {
  const objects = new Map();
  let sequence = 0;
  return {
    objects,
    failCandidate: false,
    async get(key) {
      const object = objects.get(key);
      if (!object) return null;
      return { etag: object.etag, async json() { return JSON.parse(object.text); }, async text() { return object.text; } };
    },
    async put(key, text, options = {}) {
      const existing = objects.get(key);
      const condition = options.onlyIf;
      if (condition?.etagDoesNotMatch === "*" && !!existing) return null;
      if (condition?.etagMatches && existing?.etag !== condition.etagMatches) return null;
      if (this.failCandidate && key.includes("/candidates/")) throw new Error("R2 write failed");
      const object = { text, etag: String(++sequence) };
      objects.set(key, object);
      return object;
    },
  };
}

// 公開一覧と大会別ファイルを同じリビジョンで用意します。
function createFiles(revision) {
  const path = "/data/tournaments/2026-11/sample.json";
  return {
    "/data/players.json": "{}",
    "/data/parts.json": "{}",
    "/data/notices.json": "{}",
    "/data/rating-state.json": "{}",
    "/data/statistics.json": "{}",
    "/data/tournaments/index.json": JSON.stringify({
      "publish-revision": revision,
      tournaments: [{ "asset-path": path, "tournament-id": "sample", "held-on": "2026-11-20" }],
    }),
    [path]: JSON.stringify({ "tournament-id": "sample", "held-on": "2026-11-20" }),
  };
}

test("初回の公開候補を保存しリビジョンを更新する", async () => {
  const bucket = createBucket();
  const result = await stagePublication(bucket, 0, createFiles(1));
  assert.equal(result.revision, 1);
  assert.equal(result.status, "staged");
  assert.equal((await readPublicationHead(bucket)).candidateKey, result["candidate-key"]);
});

test("古い基準リビジョンからの更新を拒否する", async () => {
  const bucket = createBucket();
  await stagePublication(bucket, 0, createFiles(1));
  await assert.rejects(() => stagePublication(bucket, 0, createFiles(1)), PublicationConflictError);
  assert.equal((await readPublicationHead(bucket)).revision, 1);
});

test("同じ基準からの並行保存は片方だけ成功する", async () => {
  const bucket = createBucket();
  const results = await Promise.allSettled([
    stagePublication(bucket, 0, createFiles(1)),
    stagePublication(bucket, 0, createFiles(1)),
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  const rejected = results.find(result => result.status === "rejected");
  assert.ok(rejected.reason instanceof PublicationConflictError);
  assert.equal((await readPublicationHead(bucket)).revision, 1);
});

test("候補の書き込み失敗では参照先を変更しない", async () => {
  const bucket = createBucket();
  const first = await stagePublication(bucket, 0, createFiles(1));
  bucket.failCandidate = true;
  await assert.rejects(() => stagePublication(bucket, 1, createFiles(2)), /R2 write failed/);
  assert.equal((await readPublicationHead(bucket)).candidateKey, first["candidate-key"]);
});

test("大会ファイルが不足している場合は確定しない", async () => {
  const bucket = createBucket();
  const files = createFiles(1);
  delete files["/data/tournaments/2026-11/sample.json"];
  await assert.rejects(() => stagePublication(bucket, 0, files), /不足/);
  assert.equal((await readPublicationHead(bucket)).revision, 0);
  assert.equal(bucket.objects.size, 0);
});

test("確定候補にmanifestを保存し、変更されていないファイルの情報を保持する", async () => {
  const bucket = createBucket();
  const first = await stagePublication(bucket, 0, createFiles(1));
  const old = JSON.parse(bucket.objects.get(first["candidate-key"]).text);
  const second = await stagePublication(bucket, 1, createFiles(2));
  const next = JSON.parse(bucket.objects.get(second["candidate-key"]).text);
  assert.ok(old["asset-manifest"]);
  assert.deepEqual(next["asset-manifest"]["/data/players.json"], old["asset-manifest"]["/data/players.json"]);
  assert.notEqual(next["asset-manifest"]["/data/tournaments/index.json"].hash, old["asset-manifest"]["/data/tournaments/index.json"].hash);
});

test("系統別保存では一覧の公開番号変更だけで大会原本を書き換えない", async () => {
  const bucket = createBucket();
  const first = await stagePublication(bucket, 0, createFiles(1));
  const old = JSON.parse(bucket.objects.get(first["candidate-key"]).text);
  assert.equal(Object.hasOwn(old, "files"), false);
  assert.equal(Object.keys(old["domain-references"]).length, 4);
  const files = createFiles(2);
  files["/data/notices.json"] = '{"notices":["更新"]}';
  const second = await stagePublication(bucket, 1, files, [], { "updated-domains": ["notices"] });
  const next = JSON.parse(bucket.objects.get(second["candidate-key"]).text);
  for (const domain of ["tournament-rating", "players", "parts"]) {
    assert.equal(next["domain-references"][domain], old["domain-references"][domain]);
  }
  assert.notEqual(next["domain-references"].notices, old["domain-references"].notices);
  assert.equal([...bucket.objects.keys()].filter(key => key.includes("/objects/")).length, 5);
  assert.deepEqual((await hydrateDomainCandidate(bucket, next)).files, files);
  assert.deepEqual((await hydrateDomainCandidate(bucket, old)).files, createFiles(1));
});

// 既存の系統別ロックも公開処理としては直列化します。
test("先行の系統ロックがあれば他系統も待機し、確定時に解除する", async () => {
  const bucket = createBucket();
  await stagePublication(bucket, 0, createFiles(1));
  const key = "preview/publications/current.json";
  const current = JSON.parse(bucket.objects.get(key).text);
  await bucket.put(key, JSON.stringify({ ...current, status: "published", "published-revision": 1 }));
  await acquireDomainLocks(bucket, ["tournament-rating"], "admin-a", "token-a", 1);
  await assert.rejects(() => acquireDomainLocks(bucket, ["notices"], "admin-b", "token-b", 1), PublicationBusyError);
  await assert.rejects(() => stagePublication(bucket, 1, createFiles(2)), PublicationConflictError);
  await releaseDomainLocks(bucket, "admin-a", "wrong");
  assert.equal((await readPublicationHead(bucket)).record["domain-locks"]["tournament-rating"].token, "token-a");
  await stagePublication(bucket, 1, createFiles(2), [], {
    "updated-domains": ["tournament-rating"], "publication-lock": { owner: "admin-a", token: "token-a", domains: ["tournament-rating"] },
  });
  assert.deepEqual((await readPublicationHead(bucket)).record["domain-locks"], {});
});

const firstToken = "00000000-0000-4000-8000-000000000001";
const secondToken = "00000000-0000-4000-8000-000000000002";

async function publishedBucket() {
  const bucket = createBucket();
  await stagePublication(bucket, 0, createFiles(1));
  const key = "preview/publications/current.json";
  const current = JSON.parse(bucket.objects.get(key).text);
  await bucket.put(key, JSON.stringify({ ...current, status: "published", "published-revision": 1 }));
  return bucket;
}

test("同時予約は先着だけ成功し、別管理者・旧画面の確定を拒否する", async () => {
  const bucket = await publishedBucket();
  const results = await Promise.allSettled([
    reservePublication(bucket, "a", { token: firstToken, "expected-revision": 1 }),
    reservePublication(bucket, "b", { token: secondToken, "expected-revision": 1 }),
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.ok(results.find(result => result.status === "rejected").reason instanceof PublicationBusyError);
  const head = await readPublicationHead(bucket);
  const reservation = head.record["publication-reservation"];
  await assert.rejects(() => acquireDomainLocks(bucket, ["notices"], "legacy", "lock", 1), PublicationBusyError);
  await assert.rejects(() => stagePublication(bucket, 1, createFiles(2)), PublicationBusyError);
  await releasePublicationReservation(bucket, "other", reservation.token);
  assert.deepEqual((await readPublicationHead(bucket)).record["publication-reservation"], reservation);
  await acquireDomainLocks(bucket, ["tournament-rating"], reservation.owner, "lock", 1, reservation.token);
  await stagePublication(bucket, 1, createFiles(2), [], {
    "updated-domains": ["tournament-rating"],
    "publication-lock": { owner: reservation.owner, token: "lock", domains: ["tournament-rating"], reservationToken: reservation.token },
  });
  assert.equal((await readPublicationHead(bucket)).record["publication-reservation"], undefined);
  await assert.rejects(() => reservePublication(bucket, "other", { token: secondToken, "expected-revision": 2 }), PublicationBusyError);
});

test("期限切れ予約は再取得でき、古い処理は確定も解除もできない", async () => {
  const bucket = await publishedBucket();
  const now = Date.now();
  await reservePublication(bucket, "a", { token: firstToken, "expected-revision": 1 }, now);
  const afterExpiry = now + PUBLICATION_RESERVATION_MS + 1;
  const expiredHead = await readPublicationHead(bucket);
  assert.throws(() => assertPublicationReservation(expiredHead, "a", firstToken, afterExpiry), PublicationBusyError);
  await reservePublication(bucket, "b", { token: secondToken, "expected-revision": 1 }, afterExpiry);
  await releasePublicationReservation(bucket, "a", firstToken);
  const head = await readPublicationHead(bucket);
  assert.throws(() => assertPublicationReservation(head, "a", firstToken, afterExpiry), PublicationBusyError);
  assert.doesNotThrow(() => assertPublicationReservation(head, "b", secondToken, afterExpiry));
  await releasePublicationReservation(bucket, "b", secondToken);
  assert.equal((await readPublicationHead(bucket)).record["publication-reservation"], null);
});


test("Worker確定途中の異常終了も期限後に予約を再取得できる", async () => {
  const bucket = await publishedBucket();
  const now = Date.now();
  await reservePublication(bucket, "a", { token: firstToken, "expected-revision": 1 }, now);
  await acquireDomainLocks(bucket, ["players"], "a", "old-worker", 1, firstToken);
  await releasePublicationReservation(bucket, "a", firstToken);
  assert.equal((await readPublicationHead(bucket)).record["publication-reservation"].token, firstToken);
  await reservePublication(bucket, "b", { token: secondToken, "expected-revision": 1 }, now + PUBLICATION_RESERVATION_MS + 1);
  const head = await readPublicationHead(bucket);
  assert.deepEqual(head.record["domain-locks"], {});
  await assert.rejects(() => stagePublication(bucket, 1, createFiles(2), [], {
    "updated-domains": ["players"],
    "publication-lock": { owner: "a", token: "old-worker", domains: ["players"], reservationToken: firstToken },
  }), PublicationBusyError);
  await releaseDomainLocks(bucket, "a", "old-worker");
  assert.equal((await readPublicationHead(bucket)).record["publication-reservation"].token, secondToken);
});
