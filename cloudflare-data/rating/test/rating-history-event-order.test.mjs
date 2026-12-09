import assert from "node:assert/strict";
import test from "node:test";
import { ratingHistoryEventKeys } from "../rating-history-validation.mjs";

const day = "2026-11-03";
const at = "2026-11-03T01:00:00.000Z";
const earlier = "2026-11-03T00:00:00.000Z";
const tournament = (id, createdAt, revision = 1) => ({ tournament: {
  "tournament-id": id, "held-on": day, "created-at": createdAt, revision,
} });
const reset = { "reset-id": "synthetic-reset", "held-on": day, "created-at": at };

test("確定履歴のキー形式と、同日同時刻の順序を維持する", () => {
  assert.deepEqual(ratingHistoryEventKeys([
    tournament("b", at), tournament("a", at, 2), tournament("previous", earlier),
  ], [reset]), [
    JSON.stringify(["tournament", "previous", 1, day, earlier]),
    JSON.stringify(["reset", "synthetic-reset", day, at]),
    JSON.stringify(["tournament", "a", 2, day, at]),
    JSON.stringify(["tournament", "b", 1, day, at]),
  ]);
});

test("入力の検証はWorkerで維持される", () => {
  assert.throws(() => ratingHistoryEventKeys([], [reset, reset]), /レートリセット履歴/);
  assert.throws(() => ratingHistoryEventKeys([tournament("invalid", "")], []), /大会登録日時/);
});
