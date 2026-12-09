/** 共通のイベント識別子。入力の検証と、再計算の対象選択は各呼び出し側が行います。 */
export function ratingTournamentEventOrder(tournament) {
  const date = tournament["held-on"];
  const created = tournament["created-at"];
  return {
    key: JSON.stringify(["tournament", tournament["tournament-id"], tournament.revision, date, created]),
    date,
    created,
  };
}

export function ratingResetEventOrder(id, date, created) {
  return { key: JSON.stringify(["reset", id, date, created]), date, created };
}

export function compareRatingEvents(left, right) {
  return left.date.localeCompare(right.date)
    || left.created.localeCompare(right.created)
    || left.key.localeCompare(right.key);
}
