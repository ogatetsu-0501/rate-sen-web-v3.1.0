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

test("既存種類への日本語200文字名は前後空白を除き、次のIDで追加できる", () => {
  const empty = { categories: [{ "type-id": "Bl" }], parts: [] };
  const previous = appendParts(empty, [{ "type-id": "Bl", name: "合成パーツ" }]);
  const original = structuredClone(previous);
  const name = "刃".repeat(200);
  const result = appendParts(previous, [{ "type-id": "Bl", name: " " + name + "　" }]);
  assert.equal(result.parts.length, 2);
  assert.deepEqual(result.parts[0], original.parts[0]);
  assert.equal(result.parts[1].name, name);
  assert.equal(result.parts[1]["part-id"], "Bl-0002");
  assert.deepEqual(previous, original);
});
