/** @typedef {{key: string, date: string, created: string}} RatingEventOrder */

/**
 * 共通のイベント識別子。入力の検証と、再計算の対象選択は各呼び出し側が行います。
 * @param {Pick<import("./types/tournament").TournamentRecord, "tournament-id" | "revision" | "held-on" | "created-at">} tournament
 * @returns {RatingEventOrder}
 */
export function ratingTournamentEventOrder(tournament) {
  const date = tournament["held-on"];
  const created = tournament["created-at"];
  return {
    key: JSON.stringify(["tournament", tournament["tournament-id"], tournament.revision, date, created]),
    date,
    created,
  };
}

/**
 * @param {string} id
 * @param {string} date
 * @param {string} created
 * @returns {RatingEventOrder}
 */
export function ratingResetEventOrder(id, date, created) {
  return { key: JSON.stringify(["reset", id, date, created]), date, created };
}

/**
 * @param {RatingEventOrder} left
 * @param {RatingEventOrder} right
 * @returns {number}
 */
export function compareRatingEvents(left, right) {
  return left.date.localeCompare(right.date)
    || left.created.localeCompare(right.created)
    || left.key.localeCompare(right.key);
}
