import { PublicationConflictError, readPublicationHead } from "./publication-store.mjs";

const LEGACY_KEY = "data/seasons/legacy-rating-snapshots.json";

/** 旧スナップショットを再計算せず変換します。大会原本との照合は必須です。 */
export function convertLegacyRatingHistory(legacy, snapshots) {
  const entries = legacy?.tournaments;
  const isValidLegacy = legacy?.version === 1 && legacy["season-id"] === "legacy"
    && legacy.verified === true && !!entries && typeof entries === "object" && !Array.isArray(entries);
  if (!isValidLegacy) throw new Error("移行用レート履歴の形式を確認してください。");
  const ordered = snapshots.slice().sort((a, b) => {
    const left = a.tournament;
    const right = b.tournament;
    return left["held-on"].localeCompare(right["held-on"])
      || left["created-at"].localeCompare(right["created-at"])
      || left["tournament-id"].localeCompare(right["tournament-id"]);
  });
  const ids = new Set(ordered.map(({ tournament }) => tournament["tournament-id"]));
  if (ids.size !== ordered.length || Object.keys(entries).length !== ids.size) {
    throw new Error("移行用大会とレート履歴が一致しません。");
  }
  // 最終参加日だけを一度補完し、元の数値や原本を変更しません。
  const lastDates = new Map();
  const checkpoints = ordered.map(({ tournament: t }) => {
    const entry = entries[t["tournament-id"]];
    const states = entry?.["rating-states"];
    // 開催日が異なる履歴を誤って同じ大会として移行しないようにします。
    const isMatchingDate = entry?.["held-on"] === t["held-on"];
    const hasValidRevision = Number.isSafeInteger(t.revision) && t.revision >= 1;
    if (!isMatchingDate || !hasValidRevision) {
      throw new Error("移行用大会の開催日またはリビジョンが不正です。");
    }
    if (!validStates(states) || !Array.isArray(t["participant-ids"])) {
      throw new Error("移行用大会の計算状態が不足しています。");
    }
    for (const id of t["participant-ids"]) {
      if (!states[id]) throw new Error("参加選手の計算状態が不足しています。");
      lastDates.set(id, t["held-on"]);
    }
    // 選手ごとに独立した状態を作り、共有参照による日付の上書きを防ぎます。
    const players = Object.fromEntries(Object.entries(states).map(([id, state]) => {
      const playerState = structuredClone(state);
      const date = lastDates.get(id);
      if (date) playerState["last-participated-on"] = date;
      return [id, playerState];
    }));
    return { "event-key": JSON.stringify(["tournament", t["tournament-id"], t.revision, t["held-on"], t["created-at"]]), players };
  });
  const history = { version: 1, checkpoints, resets: [] };
  validateRatingHistory(history, ordered);
  return history;
}

/** 計算の正しさは管理端末を信頼し、保存形式と欠落だけを確認します。 */
function validStates(players) {
  return !!players && typeof players === "object" && !Array.isArray(players)
    && Object.values(players).every(state => !!state
      && Number.isFinite(state.rating)
      && Number.isFinite(state.deviation) && state.deviation > 0
      && Number.isFinite(state.volatility) && state.volatility > 0
      && Number.isSafeInteger(state["absence-count"]) && state["absence-count"] >= 0);
}

export function validateRatingHistory(history, snapshots) {
  const hasShape = history?.version === 1 && Array.isArray(history.checkpoints) && Array.isArray(history.resets);
  if (!hasShape) throw new Error("確定済みレート履歴が不足しています。");
  const events = snapshots.map(({ tournament: t }) => ({
    key: JSON.stringify(["tournament", t["tournament-id"], t.revision, t["held-on"], t["created-at"]]),
    date: t["held-on"], created: t["created-at"],
  }));
  const resetIds = new Set();
  for (const reset of history.resets) {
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
  const matches = history.checkpoints.length === events.length
    && events.every((event, index) => {
      const checkpoint = history.checkpoints[index];
      return checkpoint?.["event-key"] === event.key && validStates(checkpoint.players);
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
  if (!revision) {
    const object = await bucket.get(LEGACY_KEY);
    if (!object) throw new Error("移行用レート履歴が不足しています。");
    const legacy = await object.json();
    const valid = legacy?.version === 1 && legacy["season-id"] === "legacy" && legacy.verified === true
      && !!legacy.tournaments && typeof legacy.tournaments === "object" && !Array.isArray(legacy.tournaments)
      && Object.values(legacy.tournaments).every(entry => validStates(entry?.["rating-states"]));
    if (!valid) throw new Error("移行用レート履歴の形式を確認してください。");
    return { revision, legacy };
  }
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
