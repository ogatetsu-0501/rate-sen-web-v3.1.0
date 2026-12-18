import test from "node:test";
import assert from "node:assert/strict";
import { planStaticMigration, applyStaticMigration } from "../static-migration-cli.mjs";
import { MIGRATION_CONFIRMATION } from "../legacy/static-initial-publication.mjs";

function setup() {
  const value = { status: "dry-run", revision: 7, "target-revision": 8,
    "expected-active": { versionId: "00000000-0000-4000-8000-000000000001", deploymentId: "00000000-0000-4000-8000-000000000002" },
    "source-digest": "a".repeat(64), "legacy-frozen": true, "tournament-count": 8,
    "player-count": 42, "file-count": 20, "battle-count": 15, "battle-event-count": 750, "battle-unindexed-count": 0,
    "battle-source-counts": { firestore: 15 }, "battle-archive-present": { "r2-v1": false, "r2-v2": true, "r2-v3": false },
    "ready-for-cutover": false };
  const state = { loseResponse: false, calls: [] };
  const receipt = { status: "published", revision: 8, "source-revision": 7, "file-count": 20, "catalog-digest": "b".repeat(64) };
  const fetcher = async (url, options) => {
    const parsed = new URL(url);
    assert.equal(parsed.origin, "https://beyrate-data-preview.ogatetsushop.workers.dev");
    assert.equal(options.headers.authorization, "Bearer token");
    assert.equal(options.redirect, "error");
    const body = JSON.parse(options.body);
    state.calls.push({ path: parsed.pathname, body });
    if (parsed.pathname.endsWith("/dry-run")) return Response.json(value);
    assert.equal(parsed.pathname, "/api/preview/static-migration/apply");
    if (state.loseResponse) throw new Error("lost");
    return Response.json(receipt);
  };
  return { value, state, receipt, fetcher };
}

test("初回移行の計画と再dry-run照合を行い、確認文字列付きで1回だけ確定する", async () => {
  const { value, state, receipt, fetcher } = setup();
  const plan = await planStaticMigration("token", 7, fetcher);
  assert.equal(plan["battle-event-count"], 750);
  assert.equal(state.calls.length, 1);
  assert.deepEqual(await applyStaticMigration("token", plan, MIGRATION_CONFIRMATION, fetcher), receipt);
  assert.deepEqual(state.calls.at(-1).body, { "expected-revision": 7, "expected-active": value["expected-active"],
    "source-digest": value["source-digest"], "migration-token": plan["migration-token"], confirmation: MIGRATION_CONFIRMATION });
  assert.equal(state.calls.length, 3);
});

test("旧経路が停止していない場合や原本・件数・配信版が変化した場合は確定しない", async () => {
  const { value, state, fetcher } = setup();
  value["legacy-frozen"] = false;
  await assert.rejects(() => planStaticMigration("token", 7, fetcher));
  value["legacy-frozen"] = true;
  const plan = await planStaticMigration("token", 7, fetcher);
  await assert.rejects(() => applyStaticMigration("token", plan, "wrong", fetcher));
  value["battle-count"] += 1;
  await assert.rejects(() => applyStaticMigration("token", plan, MIGRATION_CONFIRMATION, fetcher));
  assert.ok(!state.calls.some(call => call.path.endsWith("/apply")));
});

test("配信応答が失われてもapplyを自動再送しない", async () => {
  const { state, fetcher } = setup();
  const plan = await planStaticMigration("token", 7, fetcher);
  state.loseResponse = true;
  await assert.rejects(() => applyStaticMigration("token", plan, MIGRATION_CONFIRMATION, fetcher), /再送せず/);
  assert.equal(state.calls.filter(call => call.path.endsWith("/apply")).length, 1);
});
