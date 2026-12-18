import test from "node:test";
import assert from "node:assert/strict";
import { prepareStaticCatalog } from "../static-data-catalog.mjs";

test("公開番号は正の安全整数で、連続した更新番号だけを受け付ける", async () => {
  const original = { "/data/players.json": '{"players":[]}' };
  const first = await prepareStaticCatalog(undefined, undefined, 1, original);
  for (const revision of [0, -1, 1.5, "1", Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(() => prepareStaticCatalog(undefined, undefined, revision, original), /入力が不正/);
  }
  for (const revision of [1, 3]) {
    await assert.rejects(() => prepareStaticCatalog(undefined, first.catalog, revision, {}), /入力が不正/);
  }
  const next = await prepareStaticCatalog(undefined, first.catalog, 2, {});
  assert.equal(next.catalog.revision, 2);
  const highest = await prepareStaticCatalog(undefined, undefined, Number.MAX_SAFE_INTEGER, original);
  assert.equal(highest.catalog.revision, Number.MAX_SAFE_INTEGER);
});
