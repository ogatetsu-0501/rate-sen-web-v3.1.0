import { test } from "node:test";
import assert from "node:assert/strict";
import { stageInitialMigration } from "../legacy/initial-migration-stage.mjs";

const base = "https://beyrate-data-preview.example.workers.dev";
const id = "12345678-1234-1234-1234-123456789abc";
const date = "2026-11-24";
const created = date + "T10:00:00Z";
const state = { rating: 1500, deviation: 350, volatility: 0.06, "absence-count": 0 };
function fixture() {
  return {
    "expected-revision": 0,
    masters: {},
    snapshots: [{
      version: 1,
      tournament: { "tournament-id": "t1", "tournament-name": "Test", "held-on": date,
        "created-at": created, "finalized-at": created, revision: 1, "participant-ids": ["0001"] },
      matches: [], "rating-state": { players: { "0001": state } },
      statistics: { tournaments: [], months: [], cumulative: {} },
    }],
    "rating-replay-history": { version: 1, resets: [], checkpoints: [{
      "event-key": JSON.stringify(["tournament", "t1", 1, date, created]), players: { "0001": state },
    }] },
  };
}
const empty = { revision: 0, "published-revision": 0, status: "empty" };

test("stages migration through normal API without deploying", async () => {
  const calls = [];
  const input = fixture();
  const result = await stageInitialMigration(input, base, "test-token", async (url, options) => {
    calls.push([url, options]);
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.authorization, "Bearer test-token");
    if (calls.length === 1) return Response.json(empty);
    if (calls.length === 2) return Response.json({ id, "object-key": "preview/snapshots/" + id + ".json", "tournament-id": "t1", "tournament-revision": 1 });
    return Response.json({ revision: 1, status: "staged", "candidate-key": "preview/publications/candidates/" + id + ".json" });
  });
  assert.equal(result.revision, 1);
  assert.deepEqual(calls.map(([url]) => url.slice(base.length)), [
    "/api/preview/publications", "/api/preview/snapshots", "/api/preview/publications",
  ]);
  assert.deepEqual(JSON.parse(calls[2][1].body), {
    "expected-revision": 0, "snapshot-ids": [id], masters: input.masters,
    "rating-replay-history": input["rating-replay-history"],
  });
});

test("rejects nonempty destination before writing", async () => {
  let calls = 0;
  await assert.rejects(stageInitialMigration(fixture(), base, "test-token", async () => {
    calls++;
    return Response.json({ ...empty, revision: 1, status: "staged" });
  }), /空ではありません/);
  assert.equal(calls, 1);
});

test("rejects other hosts before sending credentials", async () => {
  await assert.rejects(stageInitialMigration(fixture(), "https://example.com", "test-token", async () => {
    assert.fail("unexpected network request");
  }), /専用プレビュー/);
});

test("stops after a failed snapshot request", async () => {
  let calls = 0;
  await assert.rejects(stageInitialMigration(fixture(), base, "test-token", async () => {
    calls++;
    return calls === 1 ? Response.json(empty) : new Response(null, { status: 503 });
  }), /HTTP 503/);
  assert.equal(calls, 2);
});
