import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import { buildPreviewPublicCatalog, buildPreviewPublicFiles, buildTournamentAsset, acceptPreparedTournamentAsset } from "../storage/build-public-files.mjs";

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

// 全体の計算結果は大会とは独立した公開リビジョンで渡します。
const publication = {
  revision: 2,
  "generated-at": "2026-11-24T00:00:00Z",
  "rating-state": snapshot["rating-state"],
  statistics: snapshot.statistics,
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

test("複数大会を同じ公開一覧にまとめ、各JSONを保持する", async () => {
  // 旧大会と新大会を逆順で渡しても、公開一覧は開催日の新しい順にします。
  const older = structuredClone(snapshot);
  older.tournament["tournament-id"] = "sample-2026-10";
  older.tournament["held-on"] = "2026-10-28";
  older.tournament["tournament-name"] = "旧合成大会";
  older.tournament["participant-ids"] = ["0001", "0002"];
  const files = await buildPreviewPublicCatalog([older, snapshot], keys, masters, publication);
  const index = JSON.parse(files["/data/tournaments/index.json"]);

  assert.equal(index.version, 2);
  assert.deepEqual(index.tournaments.map((entry) => entry["tournament-id"]), [
    "sample-2026-11", "sample-2026-10",
  ]);
  assert.equal(Object.keys(files).length, 8);
  for (const entry of index.tournaments) {
    const asset = JSON.parse(files[entry["asset-path"]]);
    assert.equal(asset["tournament-id"], entry["tournament-id"]);
    assert.equal(asset["held-on"], entry["held-on"]);
    assert.equal(asset["private-data"]["key-id"], "preview-test-key");
  }
});

test("重複する大会IDは一覧の上書き前に拒否する", async () => {
  // 同じ大会が複数入力された場合は、片方を黙って捨てません。
  const duplicate = structuredClone(snapshot);
  duplicate.tournament.revision = 2;
  await assert.rejects(
    () => buildPreviewPublicCatalog([snapshot, duplicate], keys, masters, publication),
    /大会IDが重複/,
  );
});

test("公開大会が空なら既存のデータを上書きしない", async () => {
  // 大会データが取得できなかった状態を、正常な空公開と区別します。
  await assert.rejects(
    () => buildPreviewPublicCatalog([], keys, masters, publication),
    /公開対象/,
  );
});

test("過去大会の修正後も最新の公開リビジョンの計算結果を採用する", async () => {
  // 大会開催順と全体計算の更新順が異なるケースです。
  const older = structuredClone(snapshot);
  older.tournament["tournament-id"] = "older";
  older.tournament["held-on"] = "2026-09-12";
  older.tournament.revision = 5;
  const recalculated = structuredClone(publication);
  recalculated.revision = 9;
  recalculated["rating-state"].players["0001"].rating = 1650;
  recalculated.statistics.cumulative["match-count"] = 2;

  const files = await buildPreviewPublicCatalog([snapshot, older], keys, masters, recalculated);
  const index = JSON.parse(files["/data/tournaments/index.json"]);
  assert.equal(index["publish-revision"], 9);
  assert.equal(JSON.parse(files["/data/rating-state.json"]).players["0001"].rating, 1650);
  assert.equal(JSON.parse(files["/data/statistics.json"]).cumulative["match-count"], 2);
});

test("全体公開リビジョンがない場合は公開候補を生成しない", async () => {
  await assert.rejects(
    () => buildPreviewPublicCatalog([snapshot], keys, masters),
    /公開リビジョン/,
  );
});

test("試合別レート変動は暗号化領域だけに格納され、復号結果が一致する", async () => {
  const input = structuredClone(snapshot);
  input["rating-changes-by-match"] = { "m-1": { "0001": 12.3, "0002": -12.3 } };
  const { data } = await buildTournamentAsset(input, keys);
  assert.equal(Object.hasOwn(data["public-data"], "rating-changes-by-match"), false);
  const encrypted = data["private-data"];
  const key = await webcrypto.subtle.importKey("raw", Buffer.from(keyBase64, "base64"), "AES-GCM", false, ["decrypt"]);
  const plaintext = await webcrypto.subtle.decrypt(
    { name: "AES-GCM", iv: Buffer.from(encrypted.iv, "base64") },
    key, Buffer.from(encrypted.ciphertext, "base64"),
  );
  const decoded = JSON.parse(new TextDecoder().decode(plaintext));
  assert.deepEqual(decoded["rating-changes-by-match"], input["rating-changes-by-match"]);
});

test("復元用レートは暗号化領域で丸めずに保持し、重複する旧形式は保存しない", async () => {
  // 上限適用前RDと小数精度を含む合成データで往復を確認します。
  const input = structuredClone(snapshot);
  input["match-rating-basis"] = {
    "0001": { "rating-before": 1500.123456789, "deviation-before": 350,
      "rating-after": 1500.234567891, "contribution-deviation": 350.123456789 },
    "0002": { "rating-before": 1600.987654321, "deviation-before": 120.123456789,
      "rating-after": 1590.987654321, "contribution-deviation": 110.123456789 },
  };
  input["rating-changes-by-match"] = { "m-1": { "0001": 12.3, "0002": -12.3 } };
  const { data } = await buildTournamentAsset(input, keys);
  assert.equal(Object.hasOwn(data["public-data"], "match-rating-basis"), false);
  const encrypted = data["private-data"];
  const key = await webcrypto.subtle.importKey("raw", Buffer.from(keyBase64, "base64"), "AES-GCM", false, ["decrypt"]);
  const plaintext = await webcrypto.subtle.decrypt(
    { name: "AES-GCM", iv: Buffer.from(encrypted.iv, "base64") },
    key, Buffer.from(encrypted.ciphertext, "base64"),
  );
  const decoded = JSON.parse(new TextDecoder().decode(plaintext));
  assert.deepEqual(decoded["match-rating-basis"], input["match-rating-basis"]);
  assert.equal(Object.hasOwn(decoded, "rating-changes-by-match"), false);
});

test("端末で生成した大会JSONは同じ文字列のまま採用する", async () => {
  const asset = await buildTournamentAsset(snapshot, keys);
  const text = JSON.stringify(asset.data, null, 2);
  const accepted = await acceptPreparedTournamentAsset(snapshot, keys, text);
  assert.equal(accepted.path, asset.path);
  assert.equal(accepted.text, text);
  assert.deepEqual(accepted.data, asset.data);
});

test("公開領域や暗号化領域への余分な平文の追加は拒否する", async () => {
  const { data } = await buildTournamentAsset(snapshot, keys);
  const changed = structuredClone(data);
  changed["public-data"]["owner-uid"] = "private-value";
  await assert.rejects(() => acceptPreparedTournamentAsset(snapshot, keys, JSON.stringify(changed)), /公開項目/);

  const added = structuredClone(data);
  added["private-data"].plaintext = "private-value";
  await assert.rejects(() => acceptPreparedTournamentAsset(snapshot, keys, JSON.stringify(added)), /公開項目/);
});

test("別の試合結果を暗号化したファイルは採用しない", async () => {
  const changed = structuredClone(snapshot);
  changed.matches[0]["player-1-score"] = 3;
  const { data } = await buildTournamentAsset(changed, keys);
  await assert.rejects(() => acceptPreparedTournamentAsset(snapshot, keys, JSON.stringify(data)), /非公開項目/);
});

test("破損した暗号文は採用しない", async () => {
  const { data } = await buildTournamentAsset(snapshot, keys);
  const bytes = Buffer.from(data["private-data"].ciphertext, "base64");
  bytes[0] ^= 1;
  data["private-data"].ciphertext = bytes.toString("base64");
  await assert.rejects(() => acceptPreparedTournamentAsset(snapshot, keys, JSON.stringify(data)));
});


test("大会専用原本からの公開アセットは旧原本のアセットと同じ公開・非公開内容になる", async () => {
  const { statistics, "rating-state": ratingState, ...local } = snapshot;
  const slim = { ...local, version: 2 };
  const asset = await buildTournamentAsset(snapshot, keys);
  const verified = await acceptPreparedTournamentAsset(slim, keys, JSON.stringify(asset.data));
  assert.equal(verified.path, asset.path);
  assert.deepEqual(verified.data, asset.data);
  const next = await buildTournamentAsset(slim, keys);
  assert.deepEqual(next.data["public-data"], asset.data["public-data"]);
  await acceptPreparedTournamentAsset(snapshot, keys, JSON.stringify(next.data));
});
