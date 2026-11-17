import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateBattle, validateSeason, validateSnapshots } from "../stage-r2-migration.mjs";

const encrypted = { "key-id": "test", iv: "test-iv", ciphertext: "test-ciphertext" };
const season = {
  version: 2, "season-id": "legacy",
  tournaments: { "tournament-a": {
    "public-data": { "held-on": "2026-11-10", "participant-ids": ["0001"], matches: [], ratings: [] },
    "private-data": encrypted,
  } },
};
const snapshots = {
  version: 1, "season-id": "legacy", verified: true,
  tournaments: { "tournament-a": { "held-on": "2026-11-10", "rating-states": {} } },
};
const battle = {
  version: 2, batches: { "batch-a": { "created-at": "2026-11-17T00:00:00Z", "private-data": encrypted } },
};

describe("R2移行事前検証", () => {
  it("大会ID・スナップショット・投稿数が一致する", () => {
    const ids = validateSeason(season);
    assert.deepEqual(ids, ["tournament-a"]);
    assert.deepEqual(validateSnapshots(snapshots, ids), ids);
    assert.deepEqual(validateBattle(battle), ["batch-a"]);
  });
  it("大会の旧シーズン外の開催を拒否する", () => {
    const changed = structuredClone(season);
    changed.tournaments["tournament-a"]["public-data"]["held-on"] = "2027-04-01";
    assert.throws(() => validateSeason(changed));
  });
  it("スナップショット欠落を拒否する", () => {
    assert.throws(() => validateSnapshots({ ...snapshots, tournaments: {} }, ["tournament-a"]));
  });
  it("投稿の暗号文欠損を拒否する", () => {
    const changed = structuredClone(battle);
    delete changed.batches["batch-a"]["private-data"].ciphertext;
    assert.throws(() => validateBattle(changed));
  });
});
