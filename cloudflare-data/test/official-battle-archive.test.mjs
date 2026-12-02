import test from "node:test";
import assert from "node:assert/strict";
import { createOfficialBattleArchive } from "../official-battle-archive.mjs";

test("詳細対戦アーカイブのみGETし、カーソルを維持して原本を列挙する", async () => {
  const calls = [];
  const prefix = "data/battle-analysis/v3/batches/";
  const bucket = createOfficialBattleArchive({ accountId: "a".repeat(32), apiToken: "private" }, async (url, options) => {
    const parsed = new URL(url);
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.authorization, "Bearer private");
    assert.ok(parsed.pathname.includes("/beyrate-battle-analysis/objects"));
    calls.push(parsed);
    if (parsed.searchParams.has("prefix")) return Response.json({ success: true, result: [{ key: prefix + "batch.json" }],
      result_info: { is_truncated: !parsed.searchParams.has("cursor"), cursor: "next" } });
    return new Response(null, { status: 404 });
  });
  const page = await bucket.list({ prefix });
  assert.equal(page.truncated, true);
  assert.equal((await bucket.list({ prefix, cursor: page.cursor })).truncated, false);
  assert.equal(await bucket.get("data/battle-analysis/batches.v2.json"), null);
  await assert.rejects(() => bucket.get("preview/publications/current.json"), /参照/);
  await assert.rejects(() => bucket.list({ prefix: "preview/" }), /条件/);
  assert.equal(calls.length, 3);
});

const prefix = "data/battle-analysis/v3/batches/";
const config = { accountId: "a".repeat(32), apiToken: "private" };
function listResponse(body) {
  return createOfficialBattleArchive(config, async () => Response.json(body)).list({ prefix });
}

test("省略可能なページ情報のない空一覧と最終ページを受け入れる", async () => {
  for (const body of [
    { success: true, result: [] },
    { success: true, result: [], result_info: {} },
    { success: true, result: [], result_info: { cursor: "" } },
    { success: true, result: [], result_info: null },
  ]) {
    assert.deepEqual(await listResponse(body), { objects: [], truncated: false, cursor: undefined });
  }
  const objects = [{ key: prefix + "batch.json" }];
  assert.deepEqual(await listResponse({ success: true, result: objects }), { objects, truncated: false, cursor: undefined });
  assert.deepEqual(await listResponse({ success: true, result: objects, result_info: { cursor: "next" } }), { objects, truncated: true, cursor: "next" });
});

test("不正応答・未完了一覧を空扱いせず、原本の欠落を防ぐ", async () => {
  for (const body of [
    { success: false, result: [] },
    { success: true, result: null },
    { success: true, result: [{ key: "invalid.json" }] },
    { success: true, result: [], result_info: { is_truncated: "false" } },
    { success: true, result: [], result_info: { is_truncated: true } },
    { success: true, result: [], result_info: { cursor: 123 } },
    { success: true, result: Array.from({ length: 200 }, (_, i) => ({ key: prefix + i + ".json" })) },
  ]) await assert.rejects(() => listResponse(body), /一覧応答が不正/);
});
