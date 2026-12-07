import test from "node:test";
import assert from "node:assert/strict";
import { storeCandidateFiles, hydrateCandidate } from "../legacy/publication-candidate-storage.mjs";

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

import { storeCandidateDomains, hydrateDomainCandidate } from "../legacy/publication-candidate-storage.mjs";

// 大会数に依存せず4回で復元でき、お知らせ変更では1系統だけ保存します。
test("domain storage uses four reads and one write for notice changes", async () => {
  const objects = new Map();
  let reads = 0;
  let writes = 0;
  const bucket = {
    async put(key, value) { writes++; objects.set(key, value); },
    async get(key) { reads++; return objects.has(key) ? { text: async () => objects.get(key) } : null; },
  };
  const files = {
    "/data/players.json": '{"name":"選手A"}',
    "/data/parts.json": "[]",
    "/data/notices.json": "[]",
    "/data/rating-state.json": "{}",
  };
  for (let i = 0; i < 100; i++) files["/data/tournaments/2026-11/" + i + ".json"] = JSON.stringify({ id: i });
  const first = await storeCandidateDomains(bucket, files);
  assert.equal(writes, 4);
  files["/data/notices.json"] = '["更新"]';
  const next = await storeCandidateDomains(bucket, files, first);
  assert.equal(writes, 5);
  assert.equal(next["tournament-rating"], first["tournament-rating"]);
  assert.deepEqual((await hydrateDomainCandidate(bucket, { "domain-references": next })).files, files);
  assert.equal(reads, 4);
  objects.set("preview/publications/objects/" + next.notices + ".json", "破損");
  await assert.rejects(hydrateDomainCandidate(bucket, { "domain-references": next }), /一致しません/);
});

import { storeChangedCandidateDomains } from "../legacy/publication-candidate-storage.mjs";

// 更新対象外のデータを取得せず、参照だけでお知らせを更新します。
test("partial domain update requires no reads and only one write", async () => {
  let writes = 0;
  const bucket = {
    async put() { writes++; },
    async get() { assert.fail("更新対象外の読み込みは禁止"); },
  };
  const previous = Object.fromEntries(["tournament-rating", "players", "parts", "notices"].map(domain => [domain, "a".repeat(64)]));
  const next = await storeChangedCandidateDomains(bucket, { "/data/notices.json": '["更新"]' }, previous, ["notices"]);
  assert.equal(writes, 1);
  assert.equal(next.players, previous.players);
  assert.equal(next["tournament-rating"], previous["tournament-rating"]);
  assert.notEqual(next.notices, previous.notices);
  await assert.rejects(storeChangedCandidateDomains(bucket, { "/data/players.json": "[]" }, previous, ["notices"]));
  assert.equal(writes, 1);
});
