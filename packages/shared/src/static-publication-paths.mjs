/** 公開処理のブラウザとWorkerで同じAPIパスを使用します。 */
export const STATIC_PUBLICATION_ROOT = "/api/preview/static";
export const STATIC_PUBLICATION_PATHS = Object.freeze({
  status: STATIC_PUBLICATION_ROOT + "/status",
  reserve: STATIC_PUBLICATION_ROOT + "/reserve",
  release: STATIC_PUBLICATION_ROOT + "/release",
  reconcile: STATIC_PUBLICATION_ROOT + "/reconcile",
  tournamentCalculation: STATIC_PUBLICATION_ROOT + "/tournament-calculation",
  tournamentCommit: STATIC_PUBLICATION_ROOT + "/tournament-commit",
  parts: STATIC_PUBLICATION_ROOT + "/parts",
  playerPrefix: STATIC_PUBLICATION_ROOT + "/players/",
  playerAdd: STATIC_PUBLICATION_ROOT + "/players/add",
  playerDisplay: STATIC_PUBLICATION_ROOT + "/players/display",
  playerDelete: STATIC_PUBLICATION_ROOT + "/players/delete",
  notices: STATIC_PUBLICATION_ROOT + "/notices",
  players: STATIC_PUBLICATION_ROOT + "/players",
  ratingHistory: STATIC_PUBLICATION_ROOT + "/rating-history",
  editableTournaments: STATIC_PUBLICATION_ROOT + "/editable-tournaments",
  personalScope: STATIC_PUBLICATION_ROOT + "/personal-scope",
  battleBatches: STATIC_PUBLICATION_ROOT + "/battle-analysis/batches",
  tournamentPrefix: STATIC_PUBLICATION_ROOT + "/tournaments/",
});
