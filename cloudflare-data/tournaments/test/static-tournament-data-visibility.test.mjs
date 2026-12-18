import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildStaticTournamentAsset, buildTournamentIndexEntry } from "../../../packages/shared/src/tournament-asset.mjs";
import { acceptPreparedTournamentAsset } from "../../storage/build-public-files.mjs";

const fixture = JSON.parse(await readFile(new URL("../../fixtures/sample-snapshot.json", import.meta.url), "utf8"));
const fixtureKey = Buffer.alloc(32, 7);
const keys = { "active-key-id": "fixture-general", keys: { "fixture-general": fixtureKey.toString("base64") } };
const adminFields = ["created-by-uid", "owner-uid", "manager-uids", "grants-next-placement-rating-protection"];

test("Static Assets大会の一覧・公開面・一般向け詳細に管理専用項目が出ない", async () => {
  const snapshot = structuredClone(fixture);
  Object.assign(snapshot.tournament, {
    "created-at": "2026-11-01T00:00:00Z",
    "created-by-uid": "fixture-admin-author",
    "owner-uid": "fixture-admin-owner",
    "manager-uids": ["fixture-admin-manager"],
    "grants-next-placement-rating-protection": true,
  });
  const asset = await buildStaticTournamentAsset(snapshot, keys);
  const text = JSON.stringify(asset.data);
  const confirmed = await acceptPreparedTournamentAsset(snapshot, keys, text, { staticFormat: true });
  const index = buildTournamentIndexEntry(snapshot.tournament, confirmed.path);
  const plain = confirmed.data["public-data"];
  const envelope = confirmed.data["private-data"];

  assert.equal(confirmed.path, asset.path);
  assert.equal(index["asset-path"], asset.path);
  assert.deepEqual(index["participant-ids"], snapshot.tournament["participant-ids"]);
  assert.deepEqual(Object.keys(envelope).sort(), ["ciphertext", "iv", "key-id"]);
  assert.equal(plain.matches.length, 1);
  assert.deepEqual(Object.keys(plain.matches[0]).sort(), [
    "group", "is-forfeit", "match-id", "match-order", "phase", "player-1-id", "player-2-id", "round",
  ]);
  assert.equal(Object.hasOwn(plain, "results"), false);
  assert.equal(Object.hasOwn(plain, "bey-entries"), false);

  const cryptoKey = await crypto.subtle.importKey("raw", fixtureKey, "AES-GCM", false, ["decrypt"]);
  const buffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: Buffer.from(envelope.iv, "base64") },
    cryptoKey,
    Buffer.from(envelope.ciphertext, "base64"),
  );
  const memberDetails = JSON.parse(new TextDecoder().decode(buffer));
  const match = snapshot.matches[0];
  assert.deepEqual(memberDetails.results[match["match-id"]], [match["player-1-score"], match["player-2-score"]]);
  for (const field of adminFields) {
    for (const section of [index, confirmed.data, plain, memberDetails]) {
      assert.equal(Object.hasOwn(section, field), false, field + " must remain admin-only");
    }
  }
  assert.ok(!text.includes("fixture-admin-"));
});
