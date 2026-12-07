import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMigrationMasters } from "../migration/verify-initial-migration.mjs";

// Firestoreから取得する最小限の選手属性を模擬します。
const players = { players: [
  { "player-id": "0001", "public-name": "A", "is-active": true },
  { "player-id": "0002", "public-name": "B", "is-active": true },
] };
const records = [
  { "management-id": "0001", "created-at": "2026-09-01T00:00:00Z", "is-rating-participant": true, "is-active": true, "login-id": "private" },
  { "management-id": "0002", "created-at": "2026-09-01T00:00:00Z", "is-rating-participant": false, "is-active": true },
];

test("migration masters retain only necessary calculation attributes", () => {
  const result = buildMigrationMasters(players, records, { parts: [] }, { notices: [] });
  assert.deepEqual(result["rating-participant-ids"], ["0001"]);
  assert.deepEqual(result["calculation-players"], records.map(record => ({
    "management-id": record["management-id"], "created-at": record["created-at"],
  })));
  assert.equal(result.players, players);
});

test("migration masters reject missing, duplicated, or stale player records", () => {
  assert.throws(() => buildMigrationMasters(players, records.slice(0, 1), {}, {}), /一致しません/);
  assert.throws(() => buildMigrationMasters(players, [records[0], records[0]], {}, {}), /一致しません/);
  const stale = structuredClone(records);
  stale[0]["is-active"] = false;
  assert.throws(() => buildMigrationMasters(players, stale, {}, {}), /一致しません/);
});

test("migration masters accept legacy flags using the same defaults as the workspace", () => {
  const legacy = structuredClone(records);
  delete legacy[0]["is-active"];
  delete legacy[0]["is-rating-participant"];
  const result = buildMigrationMasters(players, legacy, { parts: [] }, { notices: [] });
  assert.deepEqual(result["rating-participant-ids"], ["0001"]);
  assert.deepEqual(result["calculation-players"], records.map(record => ({
    "management-id": record["management-id"], "created-at": record["created-at"],
  })));
});

test("migration masters report missing creation dates instead of inventing them", () => {
  const legacy = structuredClone(records);
  delete legacy[0]["created-at"];
  assert.throws(() => buildMigrationMasters(players, legacy, {}, {}), /"invalid-created-at":\["0001"\]/);
});
