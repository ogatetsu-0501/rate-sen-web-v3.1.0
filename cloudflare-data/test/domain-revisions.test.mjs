import test from "node:test";
import assert from "node:assert/strict";
import { readDomainRevisions, nextDomainRevisions } from "../legacy/publication-store.mjs";

// 旧公開候補を変更せず、既存番号から系統別管理へ移行します。
test("legacy revision initializes all domains", () => {
  assert.deepEqual(readDomainRevisions({ revision: 7 }), {
    "tournament-rating": 7, players: 7, parts: 7, notices: 7,
  });
});

// 大会更新では独立したマスターの版を変更しません。
test("only selected domains advance", () => {
  const head = { revision: 9, record: { "domain-revisions": {
    "tournament-rating": 7, players: 8, parts: 7, notices: 9,
  } } };
  assert.deepEqual(nextDomainRevisions(head, ["tournament-rating"]), {
    "tournament-rating": 8, players: 8, parts: 7, notices: 9,
  });
  assert.equal(head.record["domain-revisions"]["tournament-rating"], 7);
  assert.throws(() => nextDomainRevisions(head, ["unknown"]));
});
