import { test } from "node:test";
import assert from "node:assert/strict";
import { validateRatingHistory, loadPublishedRatingHistory } from "../rating-history.mjs";
import { selectStates } from "../tournament-commit-validation.mjs";
import { convertLegacyRatingHistory } from "../legacy-rating-migration.mjs";

/** 大会と計算済みチェックポイントが同じイベントを示すか検証します。 */
const tournament = {
  tournament: {
    "tournament-id": "test-1",
    revision: 1,
    "held-on": "2026-11-20",
    "created-at": "2026-11-19T12:00:00Z",
  },
};
const eventKey = JSON.stringify(["tournament", "test-1", 1, "2026-11-20", "2026-11-19T12:00:00Z"]);
const state = { rating: 1510, deviation: 290, volatility: 0.06, "absence-count": 0 };

/** 有効な計算履歴はレート値を変更せず受け入れます。 */
test("accepts matching checkpoints", () => {
  const history = { version: 1, checkpoints: [{ "event-key": eventKey, players: { "0001": state } }], resets: [] };
  assert.doesNotThrow(() => validateRatingHistory(history, [tournament]));
  assert.equal(history.checkpoints[0].players["0001"].rating, 1510);
});

/** 大会リビジョンとチェックポイントが異なる場合は保存しません。 */
test("rejects stale tournament revision", () => {
  const history = { version: 1, checkpoints: [{ "event-key": eventKey, players: { "0001": state } }], resets: [] };
  const updated = { tournament: { ...tournament.tournament, revision: 2 } };
  assert.throws(() => validateRatingHistory(history, [updated]), /一致しません/);
});

/** 欠落した履歴と不正なRDを拒否します。 */
test("rejects missing checkpoints and invalid rating state", () => {
  assert.throws(() => validateRatingHistory({ version: 1, checkpoints: [], resets: [] }, [tournament]), /一致しません/);
  const history = { version: 1, checkpoints: [{ "event-key": eventKey, players: { "0001": { ...state, deviation: -1 } } }], resets: [] };
  assert.throws(() => validateRatingHistory(history, [tournament]), /一致しません/);
});

/** 旧レート値を維持し、不参加者の日付も次のチェックポイントへ引き継ぎます。 */
test("converts legacy states without recalculating ratings", () => {
  const first = { tournament: { ...tournament.tournament, "participant-ids": ["0001"] } };
  const second = { tournament: { ...tournament.tournament, "tournament-id": "test-2", "held-on": "2026-11-21", "participant-ids": ["0002"] } };
  const legacy = { version: 1, "season-id": "legacy", verified: true, tournaments: {
    "test-1": { "held-on": "2026-11-20", "rating-states": { "0001": state } },
    "test-2": { "held-on": "2026-11-21", "rating-states": { "0001": state, "0002": state } },
  } };
  const original = structuredClone(legacy);
  const history = convertLegacyRatingHistory(legacy, [second, first]);
  assert.deepEqual(history.checkpoints[0].players["0001"], { ...state, "last-participated-on": "2026-11-20" });
  assert.deepEqual(history.checkpoints[1].players["0001"], history.checkpoints[0].players["0001"]);
  assert.equal(history.checkpoints[1].players["0002"]["last-participated-on"], "2026-11-21");
  assert.deepEqual(legacy, original);
  // 大会の日付が異なる場合は、既存レートを誤った履歴へ結び付けません。
  const wrongDate = { tournament: { ...first.tournament, "held-on": "2026-11-19" } };
  assert.throws(() => convertLegacyRatingHistory(legacy, [wrongDate, second]), /開催日/);
  assert.throws(() => convertLegacyRatingHistory(legacy, [first]), /一致しません/);
});

/** 未配信時は旧形式を返さず、配信済み候補だけを参照します。 */
test("published history never reads legacy R2 objects", async () => {
  const calls = [];
  const bucket = { async get(key) { calls.push(key); return null; } };
  await assert.rejects(loadPublishedRatingHistory(bucket, 0), { name: "PublicationConflictError" });
  assert.deepEqual(calls, ["preview/publications/current.json"]);
});

test("published history uses published candidate even when a newer candidate is staged", async () => {
  const history = { version: 1, checkpoints: [{ "event-key": eventKey, players: { "0001": state } }], resets: [] };
  const records = new Map([
    ["preview/publications/current.json", { revision: 2, status: "staged", "candidate-key": "new", "published-revision": 1, "published-candidate-key": "old" }],
    ["old", { revision: 1, "rating-replay-history": history }],
  ]);
  const bucket = { async get(key) {
    const value = records.get(key);
    return value ? { etag: "test", async json() { return value; } } : null;
  } };
  assert.deepEqual(await loadPublishedRatingHistory(bucket, 1), { revision: 1, history });
  await assert.rejects(loadPublishedRatingHistory(bucket, 2), { name: "PublicationConflictError" });
});

/** 新旧形式の入力を受け入れ、公開用状態からは不要な項目だけを除去します。 */
test("accepts states without absence counts and removes legacy counts from new outputs", () => {
  const previous = { ...state, "absence-count": 8, "last-participated-on": "2026-11-20" };
  const expected = { rating: previous.rating, deviation: previous.deviation,
    volatility: previous.volatility, "last-participated-on": previous["last-participated-on"] };
  const projected = selectStates({ "0001": previous });
  assert.deepEqual(projected, { "0001": expected });
  assert.equal(previous["absence-count"], 8);
  for (const players of [{ "0001": previous }, projected]) {
    const history = { version: 1, checkpoints: [{ "event-key": eventKey, players }], resets: [] };
    assert.doesNotThrow(() => validateRatingHistory(history, [tournament]));
  }
});
