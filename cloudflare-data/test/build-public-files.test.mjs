import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import { buildPreviewPublicFiles, buildTournamentAsset } from "../build-public-files.mjs";

/**
 * 合成大会だけを用いて、月別ディレクトリ・大会別JSONを確認します。
 * FirebaseやCloudflareへ接続せず、暗号化もNodeのWeb Cryptoで検証します。
 */
const fixtureUrl = new URL("../fixtures/sample-snapshot.json", import.meta.url);
const snapshot = JSON.parse(await readFile(fixtureUrl, "utf-8"));
const keyBase64 = Buffer.alloc(32, 17).toString("base64");
const keys = { "active-key-id": "preview-test-key", keys: { "preview-test-key": keyBase64 } };
const masters = {
  players: { version: 1, players: [] },
  parts: { version: 1, parts: [], categories: [] },
  notices: { version: 1, notices: [] },
};

test("1大会を年月ディレクトリの1ファイルへまとめる", async () => {
  const asset = await buildTournamentAsset(snapshot, keys);

  assert.equal(asset.path, "/data/tournaments/2026-11/sample-2026-11.json");
  assert.equal(asset.data["tournament-id"], "sample-2026-11");
  assert.equal(asset.data.version, 2);
  assert.deepEqual(asset.data["public-data"]["participant-ids"], ["0001", "0002"]);
  assert.equal(asset.data["public-data"].matches.length, 1);
  assert.equal(asset.data["public-data"].matches[0]["player-1-score"], undefined);
  assert.equal(asset.data["public-data"]["bey-entries"], undefined);
  assert.equal(asset.data["private-data"]["key-id"], "preview-test-key");
});

test("同じ大会JSONからAES-GCMで試合結果を復号できる", async () => {
  const asset = await buildTournamentAsset(snapshot, keys);
  const encrypted = asset.data["private-data"];
  const key = await webcrypto.subtle.importKey(
    "raw",
    Buffer.from(keyBase64, "base64"),
    "AES-GCM",
    false,
    ["decrypt"],
  );
  const plaintext = await webcrypto.subtle.decrypt(
    { name: "AES-GCM", iv: Buffer.from(encrypted.iv, "base64") },
    key,
    Buffer.from(encrypted.ciphertext, "base64"),
  );
  const decoded = JSON.parse(new TextDecoder().decode(plaintext));

  assert.deepEqual(decoded.results.m1 ?? decoded.results["m-1"], [4, 2]);
  assert.deepEqual(decoded["bey-entries"], {});
});

test("公開一覧と大会別ファイルが一致し、統計は暗号化しない", async () => {
  const files = await buildPreviewPublicFiles(snapshot, keys, masters);
  const index = JSON.parse(files["/data/tournaments/index.json"]);
  const entry = index.tournaments[0];

  assert.equal(Object.keys(files).length, 7);
  assert.equal(entry["asset-path"], "/data/tournaments/2026-11/sample-2026-11.json");
  assert.equal(JSON.parse(files[entry["asset-path"]])["tournament-id"], entry["tournament-id"]);
  assert.deepEqual(JSON.parse(files["/data/statistics.json"]), snapshot.statistics);
});

test("不正な大会IDは静的パスに使わない", async () => {
  const invalid = structuredClone(snapshot);
  invalid.tournament["tournament-id"] = "../unsafe";

  await assert.rejects(
    () => buildTournamentAsset(invalid, keys),
    /大会ID/,
  );
});

test("認証用の暗号鍵がないと配信ファイルを生成しない", async () => {
  await assert.rejects(
    () => buildTournamentAsset(snapshot, { "active-key-id": "missing", keys: {} }),
    /暗号鍵/,
  );
});
