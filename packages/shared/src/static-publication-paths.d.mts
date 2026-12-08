export const STATIC_PUBLICATION_ROOT: "/api/preview/static";
export const STATIC_PUBLICATION_PATHS: Readonly<{
  status: "/api/preview/static/status";
  reserve: "/api/preview/static/reserve";
  release: "/api/preview/static/release";
  reconcile: "/api/preview/static/reconcile";
  tournamentCalculation: "/api/preview/static/tournament-calculation";
  tournamentCommit: "/api/preview/static/tournament-commit";
  parts: "/api/preview/static/parts";
  playerAdd: "/api/preview/static/players/add";
  playerDisplay: "/api/preview/static/players/display";
  notices: "/api/preview/static/notices";
  players: "/api/preview/static/players";
  ratingHistory: "/api/preview/static/rating-history";
  editableTournaments: "/api/preview/static/editable-tournaments";
  personalScope: "/api/preview/static/personal-scope";
  battleBatches: "/api/preview/static/battle-analysis/batches";
  tournamentPrefix: "/api/preview/static/tournaments/";
}>;
