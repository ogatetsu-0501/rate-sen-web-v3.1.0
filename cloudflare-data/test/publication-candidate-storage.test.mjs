import test from "node:test";
import assert from "node:assert/strict";
import { storeCandidateFiles, hydrateCandidate } from "../publication-candidate-storage.mjs";

// R2の代わりにメモリを使用し、保存回数と復元内容を確認します。
test("unchanged files reuse references and legacy candidates remain readable", async () => {
  const objects = new Map();
  let writes = 0;
  const bucket = {
    async put(key, value) { writes++; objects.set(key, value); },
    async get(key) {
      if (!objects.has(key)) return null;
      return { text: async () => objects.get(key) };
    },
  };
  const first = { "/data/players.json": "{}", "/data/notices.json": "[]" };
  const references = await storeCandidateFiles(bucket, first);
  const second = { "/data/players.json": "{}", "/data/notices.json": "[1]" };
  const next = await storeCandidateFiles(bucket, second, references);
  assert.equal(writes, 3);
  assert.equal(next["/data/players.json"], references["/data/players.json"]);
  assert.deepEqual((await hydrateCandidate(bucket, { "file-references": next })).files, second);
  assert.deepEqual(await hydrateCandidate(bucket, { files: first }), { files: first });
  objects.clear();
  await assert.rejects(hydrateCandidate(bucket, { "file-references": next }));
});
