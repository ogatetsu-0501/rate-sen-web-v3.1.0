import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { verifyPublishedArchive } from "../verify-r2-migration.mjs";

/**
 * 本番データを使わず、移行対象3ファイルのハッシュとサイズを定義します。
 * 3ファイルが揃っているときだけ移行検証を許可します。
 */
const EXPECTED_KEYS = [
  "data/seasons/legacy.json",
  "data/seasons/legacy-rating-snapshots.json",
  "data/battle-analysis/batches.v2.json",
];
const CONTENT = Buffer.from('{"version":2}');
const HASH = createHash("sha256").update(CONTENT).digest("hex");

function createManifest() {
  return {
    version: 1,
    status: "validated",
    files: Object.fromEntries(EXPECTED_KEYS.map((key) => [
      key, { sha256: HASH, bytes: CONTENT.length },
    ])),
  };
}

/** 正しい3ファイルの応答は全件一致として返します。 */
test("移行対象3ファイルのSHA-256とバイト長が一致する", async () => {
  const fetcher = async () => new Response(CONTENT, { status: 200 });
  const result = await verifyPublishedArchive(
    createManifest(), "https://worker.example", fetcher,
  );
  assert.equal(result.status, "matched");
  assert.equal(result.results.length, 3);
});

/** 404を「まだ公開されていないだけ」と誤判定しません。 */
test("HTTP 404を新規データ未公開として受け入れない", async () => {
  const fetcher = async () => new Response("not found", { status: 404 });
  const result = await verifyPublishedArchive(
    createManifest(), "https://worker.example", fetcher,
  );
  assert.equal(result.status, "failed");
  assert.equal(result.failures.length, 3);
  assert.equal(result.failures[0].status, 404);
});

/** 通信できても内容が違うときは失敗させます。 */
test("破損または古いアーカイブをSHA-256不一致で拒否する", async () => {
  const fetcher = async () => new Response("old", { status: 200 });
  const result = await verifyPublishedArchive(
    createManifest(), "https://worker.example", fetcher,
  );
  assert.equal(result.status, "failed");
  assert.equal(result.failures.length, 3);
});

/** マニフェストの欠落や破損を成功として扱わないことを確認します。 */
test("空の検証対象・不足ファイル・不正SHA-256を拒否する", async () => {
  const empty = { version: 1, status: "validated", files: {} };
  const incomplete = createManifest();
  delete incomplete.files[EXPECTED_KEYS[0]];
  const invalidHash = createManifest();
  invalidHash.files[EXPECTED_KEYS[0]].sha256 = "invalid";
  const fetcher = async () => new Response(CONTENT, { status: 200 });

  for (const manifest of [empty, incomplete, invalidHash]) {
    await assert.rejects(
      verifyPublishedArchive(manifest, "https://worker.example", fetcher),
    );
  }
});
