import { test } from "node:test";
import assert from "node:assert/strict";
import { validateRatingHistory } from "../rating-history.mjs";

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
