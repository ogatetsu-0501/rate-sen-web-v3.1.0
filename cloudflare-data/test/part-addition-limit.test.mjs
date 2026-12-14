import assert from "node:assert/strict";
import { test } from "node:test";

import { appendParts, MAX_ADDITIONS } from "../masters/part-additions.mjs";

test("パーツ独立公開は100件を受け付け、0件・101件を拒否する", () => {
  const previous = { categories: [{ "type-id": "Bl" }], parts: [] };
  const additions = Array.from({ length: 101 }, (_, i) => ({ "type-id": "Bl", name: "追加" + i }));
  assert.equal(MAX_ADDITIONS, 100);
  assert.throws(() => appendParts(previous, []), /追加パーツが不正/);
  assert.throws(() => appendParts(previous, additions), /追加パーツが不正/);
  const result = appendParts(previous, additions.slice(0, 100));
  assert.equal(result.parts.length, 100);
  assert.equal(result.parts.at(-1)["part-id"], "Bl-0100");
  assert.deepEqual(previous, { categories: [{ "type-id": "Bl" }], parts: [] });
});
