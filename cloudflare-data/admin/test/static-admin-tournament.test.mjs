import assert from "node:assert/strict";
import { test } from "node:test";
import { readStaticAdminTournament } from "../static-admin-read.mjs";
import { sealAdminAsset } from "../static-admin-crypto.mjs";
import { prepareStaticCatalog } from "../../storage/static-data-catalog.mjs";
import { PublicationRequestError } from "../../publication/publication-errors.mjs";
import { toTournamentSnapshot } from "../../tournaments/validate.mjs";
import { respond, respondWorkerError } from "../../routes/worker-http.mjs";

const path = "/data/admin/tournaments/fixture.json";
const actor = { uid: "fixture-admin", role: "admin" };
const request = new Request("https://fixture.invalid/admin-tournament");

test("配信元の一般例外を固定文にし、既存HTTP分類と業務エラーは保つ", async () => {
  for (const [error, status, message] of [
    [new TypeError("synthetic binding detail"), 401, "確定大会原本を読み取れません。"],
    [new Error("合成設定が不足しています"), 400, "確定大会原本を読み取れません。"],
    [new PublicationRequestError("既存の合成業務エラー", 409), 409, "既存の合成業務エラー"],
  ]) {
    const assets = { fetch: async () => { throw error; } };
    const response = await readStaticAdminTournament(assets, { manifest: { [path]: {} } }, actor, "fixture", {})
      .catch(reason => respondWorkerError(request, {}, reason));
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { error: message });
  }
});

test("正常な大会原本と管理者の閲覧範囲は変更しない", async () => {
  const keys = { "active-key-id": "fixture", keys: { fixture: Buffer.alloc(32, 21).toString("base64") } };
  const snapshot = {
    version: 2,
    tournament: { "tournament-id": "fixture", "tournament-name": "合成大会", "held-on": "2026-09-12",
      "finalized-at": "2026-09-12T09:00:00Z", revision: 2, "participant-ids": [], "created-by-uid": actor.uid },
    matches: [],
  };
  const text = await sealAdminAsset(path, snapshot, keys);
  const { catalog } = await prepareStaticCatalog(undefined, undefined, 7, { [path]: text });
  const assets = { async fetch(req) {
    assert.equal(this, assets);
    assert.equal(new URL(req.url).pathname, path);
    return new Response(text);
  } };
  assert.deepEqual(await readStaticAdminTournament(assets, catalog, actor, "fixture", keys), snapshot);
  await assert.rejects(readStaticAdminTournament(assets, catalog, { ...actor, uid: "other" }, "fixture", keys), { status: 403 });
});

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

test("旧移行・現行の大会原本は派生レート項目を補完せず、存在する値をそのまま返す", async () => {
  const id = "fixture";
  const path = "/data/admin/tournaments/" + id + ".json";
  const keys = { "active-key-id": "fixture", keys: { fixture: Buffer.alloc(32, 21).toString("base64") } };
  const admin = { uid: "fixture-admin", role: "admin" };
  const tournament = { "tournament-id": id, "tournament-name": "合成大会", "held-on": "2026-09-12",
    "finalized-at": "2026-09-12T09:00:00Z", revision: 2, "participant-ids": ["p1", "p2"],
    "created-by-uid": admin.uid };
  const matches = [{ "match-id": "m1", "player-1-management-id": "p1", "player-2-management-id": "p2",
    "player-1-score": 4, "player-2-score": 1 }];
  const legacySource = { version: 1, tournament, matches, "rating-state": { players: {} },
    statistics: { tournaments: [], months: [], cumulative: {} } };
  const cases = [
    { snapshot: toTournamentSnapshot(legacySource), expected: {} },
    { snapshot: toTournamentSnapshot({ ...legacySource, "rating-changes-by-match": { m1: { p1: 1, p2: -1 } } }),
      expected: { "rating-changes-by-match": { m1: { p1: 1, p2: -1 } } } },
    { snapshot: { version: 2, tournament, matches, "match-rating-basis": { p1: {
      "rating-before": 1500, "deviation-before": 200, "rating-after": 1501, "contribution-deviation": 180,
    } } }, expected: { "match-rating-basis": { p1: {
      "rating-before": 1500, "deviation-before": 200, "rating-after": 1501, "contribution-deviation": 180,
    } } } },
  ];
  for (const { snapshot, expected } of cases) {
    const text = await sealAdminAsset(path, snapshot, keys);
    const { catalog } = await prepareStaticCatalog(undefined, undefined, 7, { [path]: text });
    const read = await readStaticAdminTournament({ fetch: async () => new Response(text) }, catalog, admin, id, keys);
    const response = respond(new Request("https://fixture.invalid/admin-tournament"), {}, read);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { version: 2, tournament, matches, ...expected });
  }
});

test("大会原本の取得と本文読取の例外は元のHTTP分類のまま固定文にする", async () => {
  const id = "fixture";
  const path = "/data/admin/tournaments/fixture.json";
  const catalog = { manifest: { [path]: {} } };
  const env = { ALLOWED_ORIGINS: "https://admin.example.test" };
  const request = new Request("https://fixture.invalid/admin-tournament", { headers: { origin: env.ALLOWED_ORIGINS } });
  for (const [error, status] of [
    [new TypeError("synthetic binding failure"), 401],
    [new Error("合成設定が不足しています"), 400],
  ]) {
    for (const fetch of [
      async () => { throw error; },
      async () => ({ ok: true, text: async () => { throw error; } }),
    ]) {
      const response = await readStaticAdminTournament({ fetch }, catalog, { uid: "fixture-admin", role: "admin" }, id, {})
        .catch(reason => respondWorkerError(request, env, reason));
      assert.equal(response.status, status);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal(response.headers.get("access-control-allow-origin"), env.ALLOWED_ORIGINS);
      assert.deepEqual(await response.json(), { error: "確定大会原本を読み取れません。" });
    }
  }
  await assert.rejects(readStaticAdminTournament({}, { manifest: {} }, { uid: "fixture-admin", role: "admin" }, id, {}),
    { status: 404, message: "大会原本がありません。" });
});

test("管理者原本で段階シードの空欄と配置順を変更せず返す", async () => {
  const keys = { "active-key-id": "fixture", keys: { fixture: Buffer.alloc(32, 21).toString("base64") } };
  const ids = ["p1", "p2", "p3", "p4", "p5"];
  const slots = ["p1", null, null, null, "p2", "p5", "p3", "p4"];
  const snapshot = {
    version: 2,
    tournament: { "tournament-id": "fixture", "tournament-name": "合成大会", "held-on": "2026-09-12",
      "finalized-at": "2026-09-12T09:00:00Z", revision: 2, "participant-ids": ids, "created-by-uid": actor.uid,
      "tournament-format": "tournament-only", "tournament-seed-player-ids": ids, "tournament-seed-slots": slots },
    matches: [],
  };
  const original = toTournamentSnapshot(snapshot);
  const text = await sealAdminAsset(path, original, keys);
  const { catalog } = await prepareStaticCatalog(undefined, undefined, 7, { [path]: text });
  const result = await readStaticAdminTournament({ fetch: async () => new Response(text) }, catalog, actor, "fixture", keys);
  assert.deepEqual(result.tournament["tournament-seed-slots"], slots);
});
