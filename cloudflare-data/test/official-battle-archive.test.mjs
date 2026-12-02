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
