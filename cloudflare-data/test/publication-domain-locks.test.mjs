import test from "node:test";
import assert from "node:assert/strict";
import { planDomainLock, planDomainRelease } from "../legacy/publication-domain-locks.mjs";

// 独立系統は同時取得でき、依存系統の取得は全体が失敗します。
test("independent locks coexist and overlapping locks fail atomically", () => {
  const head = { revision: 5, record: {} };
  head.record["domain-locks"] = planDomainLock(head, ["tournament-rating"], "a", "first");
  head.record["domain-locks"] = planDomainLock(head, ["players"], "b", "second");
  assert.throws(() => planDomainLock(head, ["parts", "tournament-rating"], "c", "third"));
  assert.equal(head.record["domain-locks"].parts, undefined);
  assert.equal(head.record["domain-locks"].players.owner, "b");
});

// 古いトークンで現在のロックを解除できません。
test("release requires matching owner and token", () => {
  const head = { revision: 5, record: {} };
  head.record["domain-locks"] = planDomainLock(head, ["players", "parts"], "a", "new");
  assert.deepEqual(planDomainRelease(head, "a", "old"), head.record["domain-locks"]);
  assert.deepEqual(planDomainRelease(head, "b", "new"), head.record["domain-locks"]);
  assert.deepEqual(planDomainRelease(head, "a", "new"), {});
});
