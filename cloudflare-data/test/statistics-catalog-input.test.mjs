import test from "node:test";
import assert from "node:assert/strict";
import { validateBrowserStatisticsInput } from "../tournaments/snapshot-catalog.mjs";
import { prepareStaticCatalog } from "../storage/static-data-catalog.mjs";

test("統計の収集なしでも大会の版・開催日・確定時刻を照合する", () => {
  const identity = {
    "tournament-id": "fixture", revision: 1, "held-on": "2026-10-01",
    "created-at": "2026-10-01T00:00:00Z", "finalized-at": "2026-10-01T01:00:00Z", "tournament-name": "合成大会",
  };
  const tournament = { ...identity, "participant-ids": ["a", "b"], "collect-bey-data": false };
  const bundle = { tournament, matches: [] };
  const input = { ...identity, version: 1, "participant-entry-count": 0, "match-count": 0, entries: [] };
  assert.equal(validateBrowserStatisticsInput(input, bundle), true);
  for (const change of [{ version: 2 }, { revision: 2 }, { "held-on": "2026-10-02" }, { "finalized-at": "" }]) {
    assert.equal(validateBrowserStatisticsInput({ ...input, ...change }, bundle), false);
  }
  assert.equal(validateBrowserStatisticsInput({ version: 2 }, { tournament: null, matches: [] }), false);
});

test("静的更新は初回と連番を受け付け、差分形式の確認を原本照合より先に行う", async () => {
  const changes = { "/data/players.json": '{"players":[]}' };
  const first = await prepareStaticCatalog(undefined, undefined, 7, changes);
  const second = await prepareStaticCatalog(undefined, first.catalog, 8, {});
  assert.equal(second.catalog.revision, 8);
  assert.deepEqual(second.catalog.manifest, first.catalog.manifest);
  for (const [revision, delta, removed] of [[9, {}, []], [8, [], []], [8, {}, null], [9, null, null]]) {
    await assert.rejects(prepareStaticCatalog(undefined, { revision: 7 }, revision, delta, removed),
      { message: "静的データ更新の入力が不正です。" });
  }
});
