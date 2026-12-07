import test from "node:test";
import assert from "node:assert/strict";
import { prepareStaticCatalog } from "../storage/static-data-catalog.mjs";
import { transitionPublication } from "../publication/static-publication-coordinator.mjs";
import { withStaticPlayerAuthReservation } from "../auth/static-player-auth-api.mjs";

const active = { versionId: "00000000-0000-4000-8000-000000000001", deploymentId: "00000000-0000-4000-8000-000000000002" };
const admin = { uid: "owner", role: "admin" };
const other = { owner: "other", token: "00000000-0000-4000-8000-000000000003", revision: 7, active };

async function setup() {
  const prepared = await prepareStaticCatalog(undefined, undefined, 7, { "/data/players.json": '{"players":[]}' });
  let state = transitionPublication(undefined, "initialize", { revision: 7, active, "catalog-digest": prepared["catalog-digest"] });
  const calls = [];
  const namespace = { idFromName: name => name, get: () => ({ async fetch(_url, options) {
    const { action, input } = JSON.parse(options.body);
    calls.push(action);
    try {
      state = transitionPublication(state, action, input);
      return Response.json(state);
    } catch (error) { return Response.json({ error: error.message }, { status: error.status }); }
  } }) };
  const env = { STATIC_PLAYER_AUTH_ENABLED: "true", STATIC_MIGRATION_FREEZE: "true", PUBLICATION_COORDINATOR: namespace,
    STATIC_ASSETS: { async fetch(request) {
      const entry = prepared.manifest[new URL(request.url).pathname];
      return new Response(Buffer.from(await prepared.get(entry.hash), "base64").toString("utf8"));
    } } };
  return { env, calls, current: () => state, reserveOther: () => { state = transitionPublication(state, "reserve", other); } };
}

test("予約中の確定カタログで更新し、成功時は即解放する", async () => {
  const { env, current, calls, reserveOther } = await setup();
  const result = await withStaticPlayerAuthReservation(env, admin, 7, async (catalog, beforeCommit) => {
    assert.equal(catalog.revision, 7);
    assert.equal(current().reservation.kind, "auth");
    assert.throws(reserveOther, { status: 409 });
    await beforeCommit();
    assert.equal(current().reservation.phase, "auth-commit");
    assert.throws(reserveOther, { status: 409 });
    return { changed: true };
  });
  assert.deepEqual(result, { changed: true });
  assert.deepEqual(calls, ["status", "reserve-auth", "start-auth-commit", "release-auth"]);
  assert.equal(current().reservation, null);
  reserveOther();
});

test("確定前エラーは解放するが、確定応答不明時は予約を保持する", async () => {
  const { env, current, reserveOther } = await setup();
  await assert.rejects(() => withStaticPlayerAuthReservation(env, admin, 7, async () => { throw new Error("入力不正"); }), /入力不正/);
  assert.equal(current().reservation, null);
  await assert.rejects(() => withStaticPlayerAuthReservation(env, admin, 7, async (_catalog, beforeCommit) => {
    await beforeCommit();
    throw new Error("応答不明");
  }), /応答不明/);
  assert.equal(current().reservation.phase, "auth-commit");
  assert.throws(reserveOther, { status: 409 });
});

test("旧版・既存の公開予約・改変されたカタログでは認証更新を開始しない", async () => {
  const { env, current, reserveOther } = await setup();
  const forbidden = () => assert.fail("認証更新禁止");
  await assert.rejects(() => withStaticPlayerAuthReservation(env, admin, 6, forbidden), { status: 409 });
  await assert.rejects(() => withStaticPlayerAuthReservation({ ...env, STATIC_ASSETS: { async fetch() {
    return new Response("{}");
  } } }, admin, 7, forbidden), /一致/);
  assert.equal(current().reservation, null);
  reserveOther();
  await assert.rejects(() => withStaticPlayerAuthReservation(env, admin, 7, forbidden), { status: 409 });
});
