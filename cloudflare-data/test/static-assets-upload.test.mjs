import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { buildAssetManifest, uploadPreviewAssets } from "../storage/static-assets-upload.mjs";

const config = { accountId: "a".repeat(32), apiToken: "mock-api-token" };
const files = {
  "/data/players.json": JSON.stringify({ players: ["選手A"] }),
  "/data/parts.json": JSON.stringify({ parts: [] }),
};
const success = (result, status = 200) => Response.json({ success: true, result }, { status });

test("UTF-8バイト数と公式SHA-256方式のハッシュを使用する", async () => {
  const { manifest, contents } = await buildAssetManifest(files);
  const bytes = Buffer.from(files["/data/players.json"]);
  const base64 = bytes.toString("base64");
  const hash = createHash("sha256").update(base64 + "json").digest("hex").slice(0, 32);
  assert.deepEqual(manifest["/data/players.json"], { hash, size: bytes.length });
  assert.equal(contents.get(hash), base64);
  assert.ok(manifest["/data/health.json"]);
});

test("差分なしなら追加アップロードせず完了JWTを受け取る", async () => {
  const calls = [];
  const result = await uploadPreviewAssets(config, files, async (url, options) => {
    calls.push(url);
    assert.equal(options.headers.authorization, "Bearer mock-api-token");
    assert.equal(Object.keys(JSON.parse(options.body).manifest).length, 3);
    return success({ jwt: "completion-token", buckets: [] });
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0], /beyrate-data-preview\/assets-upload-session$/);
  assert.deepEqual(result, { completionToken: "completion-token", fileCount: 3, uploadedCount: 0 });
});

test("Cloudflareが要求したファイルのみをBase64 multipartで送る", async () => {
  const { manifest } = await buildAssetManifest(files);
  const first = manifest["/data/players.json"].hash;
  const second = manifest["/data/parts.json"].hash;
  let calls = 0;
  const result = await uploadPreviewAssets(config, files, async (url, options) => {
    calls += 1;
    if (calls === 1) return success({ jwt: "session-token", buckets: [[first], [second]] });
    assert.match(url, /workers\/assets\/upload\?base64=true$/);
    assert.equal(options.headers.authorization, "Bearer session-token");
    const hash = calls === 2 ? first : second;
    const path = calls === 2 ? "/data/players.json" : "/data/parts.json";
    assert.deepEqual([...options.body.keys()], [hash]);
    assert.equal(await options.body.get(hash).text(), Buffer.from(files[path]).toString("base64"));
    assert.equal(options.body.get(hash).type, "application/json");
    return calls === 2 ? success({}) : success({ jwt: "completion-token" }, 201);
  });
  assert.equal(calls, 3);
  assert.equal(result.uploadedCount, 2);
  assert.equal(result.completionToken, "completion-token");
});

test("未知のハッシュを要求された場合は送信前に停止する", async () => {
  let calls = 0;
  await assert.rejects(() => uploadPreviewAssets(config, files, async () => {
    calls += 1;
    return success({ jwt: "session", buckets: [["unknown"]] });
  }), /ハッシュ/);
  assert.equal(calls, 1);
});

test("完了JWTがない場合やHTTPエラーは成功扱いしない", async () => {
  const { manifest } = await buildAssetManifest(files);
  const hash = manifest["/data/players.json"].hash;
  for (const response of [success({}), new Response("secret", { status: 500 })]) {
    let calls = 0;
    await assert.rejects(() => uploadPreviewAssets(config, files, async () => {
      calls += 1;
      return calls === 1 ? success({ jwt: "session", buckets: [[hash]] }) : response;
    }), /完了|HTTP 500/);
    assert.equal(calls, 2);
  }
});

test("非公開R2原本のパスと不正なJSONを拒否する", async () => {
  await assert.rejects(() => buildAssetManifest({ "/preview/snapshots/raw.json": "{}" }), /パス/);
  await assert.rejects(() => buildAssetManifest({ "/data/players.json": "invalid" }), SyntaxError);
});

test("保存済みmanifestは要求されたファイルだけ変換する", async () => {
  const { manifest } = await buildAssetManifest(files);
  const hash = manifest["/data/players.json"].hash;
  let calls = 0;
  const result = await uploadPreviewAssets(config, files, async (url, options) => {
    calls++;
    if (calls === 1) {
      assert.deepEqual(JSON.parse(options.body).manifest, manifest);
      return success({ jwt: "session", buckets: [[hash]] });
    }
    assert.equal(await options.body.get(hash).text(), Buffer.from(files["/data/players.json"]).toString("base64"));
    return success({ jwt: "complete" }, 201);
  }, manifest);
  assert.equal(result.uploadedCount, 1);
  assert.equal(calls, 2);
});

test("保存済みmanifestの欠落や要求されたファイルの内容不一致は拒否する", async () => {
  const { manifest } = await buildAssetManifest(files);
  const changed = { ...files, "/data/players.json": '{"players":[]}' };
  let calls = 0;
  await assert.rejects(() => uploadPreviewAssets(config, changed, async () => {
    calls++;
    return success({ jwt: "session", buckets: [[manifest["/data/players.json"].hash]] });
  }, manifest), /内容が一致/);
  assert.equal(calls, 1);
  delete manifest["/data/parts.json"];
  await assert.rejects(() => uploadPreviewAssets(config, files, async () => {
    throw new Error("APIを呼び出してはいけません");
  }, manifest), /アセット情報/);
});

test("更新されたファイルだけハッシュを計算し、削除したパスは残さない", async () => {
  const previous = await buildAssetManifest(files);
  const nextFiles = { "/data/players.json": files["/data/players.json"], "/data/notices.json": '{"notices":[]}' };
  const next = await buildAssetManifest(nextFiles, { files, manifest: previous.manifest });
  const full = await buildAssetManifest(nextFiles);
  assert.deepEqual(next.manifest, full.manifest);
  assert.equal(next.contents.size, 1);
  assert.equal(Object.hasOwn(next.manifest, "/data/parts.json"), false);
  assert.equal(next.contents.has(next.manifest["/data/players.json"].hash), false);
});
