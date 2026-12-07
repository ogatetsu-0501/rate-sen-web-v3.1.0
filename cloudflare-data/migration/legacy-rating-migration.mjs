import { validateRatingHistory, validStates } from "../rating/rating-history-validation.mjs";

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

