import assert from "node:assert/strict";
import { test } from "node:test";
import { readStaticAdminTournament } from "../static-admin-read.mjs";
import { sealAdminAsset } from "../static-admin-crypto.mjs";
import { prepareStaticCatalog } from "../../storage/static-data-catalog.mjs";
import { PublicationRequestError } from "../../publication/publication-errors.mjs";
import { respondWorkerError } from "../../routes/worker-http.mjs";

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
