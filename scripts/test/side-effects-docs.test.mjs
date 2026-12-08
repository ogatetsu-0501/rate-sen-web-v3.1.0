import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

test("side effect ownership map names current source entry points", async () => {
  const doc = new URL("../../docs/SIDE_EFFECTS.md", import.meta.url);
  const markdown = await readFile(doc, "utf8");
  const sources = [...markdown.matchAll(/\]\((\.\.\/[^\s)]+)\)/g)].map(match => match[1]);
  assert.ok(sources.length >= 12, "the map must cover each group of side effects");
  for (const path of sources) await access(new URL(path, doc));
});
