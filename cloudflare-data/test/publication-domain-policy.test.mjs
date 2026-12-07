import test from "node:test";
import assert from "node:assert/strict";
import { requiredPublicationDomains, assertPublicationDomains } from "../legacy/publication-domain-policy.mjs";
import { planDomainLock } from "../legacy/publication-domain-locks.mjs";

// 表示変更と計算に影響する変更を分離します。
test("publication dependencies distinguish independent and dependent operations", () => {
  assert.deepEqual(requiredPublicationDomains("player-add"), ["players"]);
  assert.deepEqual(requiredPublicationDomains("player-display-update"), ["players"]);
  assert.deepEqual(requiredPublicationDomains("player-delete"), ["players", "tournament-rating"]);
  assert.deepEqual(requiredPublicationDomains("part-update"), ["parts", "tournament-rating"]);
  assert.deepEqual(requiredPublicationDomains("notice-update"), ["notices"]);
  assert.throws(() => requiredPublicationDomains("unknown"));
});

// 無関係な版の進行は許容し、古い依存版や別申請は拒否します。
test("commit checks only required domain revisions and matching lock", () => {
  const head = { revision: 5, record: { "domain-revisions": {
    "tournament-rating": 5, players: 5, parts: 5, notices: 5,
  } } };
  head.record["domain-locks"] = planDomainLock(head, ["tournament-rating"], "a", "token");
  head.revision = 6;
  head.record["domain-revisions"].players = 6;
  assert.doesNotThrow(() => assertPublicationDomains(head, "tournament-update", "a", "token"));
  assert.throws(() => assertPublicationDomains(head, "tournament-update", "a", "old"));
  head.record["domain-revisions"]["tournament-rating"] = 6;
  assert.throws(() => assertPublicationDomains(head, "tournament-update", "a", "token"));
});
