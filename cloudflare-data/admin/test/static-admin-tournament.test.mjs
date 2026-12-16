import assert from "node:assert/strict";
import { test } from "node:test";
import { readStaticAdminTournament } from "../static-admin-read.mjs";
import { sealAdminAsset } from "../static-admin-crypto.mjs";
import { prepareStaticCatalog } from "../../storage/static-data-catalog.mjs";
import { respond } from "../../routes/worker-http.mjs";

test("確定大会原本の外向きJSONはスコア欠落・null・0を変換しない", async () => {
  const id = "fixture";
  const path = "/data/admin/tournaments/" + id + ".json";
  const keys = { "active-key-id": "fixture", keys: { fixture: Buffer.alloc(32, 21).toString("base64") } };
  const admin = { uid: "fixture-admin", role: "admin" };
  const snapshot = {
    version: 2,
    tournament: { "tournament-id": id, "tournament-name": "合成大会", "held-on": "2026-09-12",
      "finalized-at": "2026-09-12T09:00:00Z", revision: 2, "participant-ids": ["p1", "p2"],
      "created-by-uid": admin.uid },
    matches: [
      { "match-id": "old", "player-1-management-id": "p1", "player-2-management-id": "p2" },
      { "match-id": "current", "player-1-management-id": "p2", "player-2-management-id": "p1",
        "player-1-score": null, "player-2-score": 0 },
    ],
  };
  const text = await sealAdminAsset(path, snapshot, keys);
  const { catalog } = await prepareStaticCatalog(undefined, undefined, 7, { [path]: text });
  const assets = { fetch: async request => {
    assert.equal(new URL(request.url).pathname, path);
    return new Response(text);
  } };
  const value = await readStaticAdminTournament(assets, catalog, admin, id, keys);
  const response = respond(new Request("https://fixture.invalid/admin-tournament"), {}, value);
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.deepEqual(payload, snapshot);
  assert.equal(Object.hasOwn(payload.matches[0], "player-1-score"), false);
  assert.equal(Object.hasOwn(payload.matches[0], "player-2-score"), false);
  assert.equal(payload.matches[1]["player-1-score"], null);
  assert.equal(payload.matches[1]["player-2-score"], 0);
});
