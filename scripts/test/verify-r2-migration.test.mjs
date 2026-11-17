import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { verifyPublishedArchive } from "../verify-r2-migration.mjs";

test("正しいR2応答のSHA-256とバイト長が一致する", async () => {
  const bytes = Buffer.from('{"version":2}');
  const manifest = {
    files: {
      "data/seasons/legacy.json": {
        sha256: createHash("sha256").update(bytes).digest("hex"),
        bytes: bytes.length,
      },
    },
  };
  const fetcher = async () => new Response(bytes, { status: 200 });
  const result = await verifyPublishedArchive(manifest, "https://worker.example", fetcher);
  assert.equal(result.status, "matched");
});

test("HTTP 404を新規データ未公開として受け入れない", async () => {
  const manifest = { files: { "data/seasons/legacy.json": { sha256: "aaa", bytes: 3 } } };
  const fetcher = async () => new Response("not found", { status: 404 });
  const result = await verifyPublishedArchive(manifest, "https://worker.example", fetcher);
  assert.equal(result.status, "failed");
  assert.equal(result.failures[0].status, 404);
});

test("破損または古いアーカイブをSHA-256不一致で拒否する", async () => {
  const manifest = { files: { "data/seasons/legacy.json": { sha256: "aaa", bytes: 3 } } };
  const fetcher = async () => new Response("old", { status: 200 });
  const result = await verifyPublishedArchive(manifest, "https://worker.example", fetcher);
  assert.equal(result.status, "failed");
});
