import { PublicationConflictError, readPublicationHead } from "./publication-store.mjs";

/** 計算の正しさは管理端末を信頼し、保存形式と欠落だけを確認します。 */
export function validStates(players) {
  return !!players && typeof players === "object" && !Array.isArray(players)
    && Object.values(players).every(state => !!state
      && Number.isFinite(state.rating)
      && Number.isFinite(state.deviation) && state.deviation > 0
      && Number.isFinite(state.volatility) && state.volatility > 0
      && Number.isSafeInteger(state["absence-count"]) && state["absence-count"] >= 0);
}

/** ブラウザのratingReplayEventsと同じ順序で、保存対象のイベントキーを組み立てます。 */
export function ratingHistoryEventKeys(snapshots, resets) {
  const events = snapshots.map(({ tournament: t }) => ({
    key: JSON.stringify(["tournament", t["tournament-id"], t.revision, t["held-on"], t["created-at"]]),
    date: t["held-on"], created: t["created-at"],
  }));
  const resetIds = new Set();
  for (const reset of resets) {
    const id = reset?.["reset-id"];
    const date = reset?.["held-on"];
    const created = reset?.["created-at"];
    const valid = typeof id === "string" && !!id && !resetIds.has(id)
      && typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
      && Number.isFinite(Date.parse(date)) && typeof created === "string" && Number.isFinite(Date.parse(created));
    if (!valid) throw new Error("レートリセット履歴の形式を確認してください。");
    resetIds.add(id);
    events.push({ key: JSON.stringify(["reset", id, date, created]), date, created });
  }
  if (events.some(event => typeof event.created !== "string" || !Number.isFinite(Date.parse(event.created)))) {
    throw new Error("大会登録日時を確認してください。");
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || a.created.localeCompare(b.created) || a.key.localeCompare(b.key));
  return events.map(event => event.key);
}

/** 数値の計算は行わず、履歴の保存形式とイベントの対応だけを確認します。 */
export function validateRatingHistory(history, snapshots) {
  const hasShape = history?.version === 1 && Array.isArray(history.checkpoints) && Array.isArray(history.resets);
  if (!hasShape) throw new Error("確定済みレート履歴が不足しています。");
  const keys = ratingHistoryEventKeys(snapshots, history.resets);
  const matches = history.checkpoints.length === keys.length
    && keys.every((key, index) => {
      const checkpoint = history.checkpoints[index];
      return checkpoint?.["event-key"] === key && validStates(checkpoint.players);
    });
  if (!matches) throw new Error("大会と確定済みレート履歴が一致しません。");
}

/** 最新の保存候補ではなく、要求された配信済みリビジョンに対応する履歴を返します。 */
export async function loadPublishedRatingHistory(bucket, revision) {
  const head = await readPublicationHead(bucket);
  const publishedRevision = head.record?.["published-revision"] ?? 0;
  if (revision !== publishedRevision || head.status === "activation-uncertain" || head.status === "publishing") {
    throw new PublicationConflictError();
  }
  // revision 0は未配信です。旧形式は通常の取得APIから返しません。
  if (!revision) throw new PublicationConflictError();
  const key = head.record?.["published-candidate-key"] ?? (head.status === "published" ? head.candidateKey : null);
  if (!key) throw new Error("配信済み候補の参照が不足しています。");
  const object = await bucket.get(key);
  if (!object) throw new Error("配信済み候補が不足しています。");
  const candidate = await object.json();
  if (candidate.revision !== revision || !candidate["rating-replay-history"]) {
    throw new Error("配信済みレート履歴が不足しています。");
  }
  return { revision, history: candidate["rating-replay-history"] };
}
