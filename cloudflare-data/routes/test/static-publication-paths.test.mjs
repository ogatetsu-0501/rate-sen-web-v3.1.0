import assert from "node:assert/strict";
import { test } from "node:test";
import { STATIC_PUBLICATION_PATHS as paths } from "../../../packages/shared/src/static-publication-paths.mjs";

test("shared publication routes preserve the previously shipped URL contract", () => {
  assert.deepEqual(paths, {
    status: "/api/preview/static/status",
    reserve: "/api/preview/static/reserve",
    release: "/api/preview/static/release",
    reconcile: "/api/preview/static/reconcile",
    tournamentCalculation: "/api/preview/static/tournament-calculation",
    tournamentCommit: "/api/preview/static/tournament-commit",
    parts: "/api/preview/static/parts",
    playerPrefix: "/api/preview/static/players/",
    playerAdd: "/api/preview/static/players/add",
    playerDisplay: "/api/preview/static/players/display",
    playerDelete: "/api/preview/static/players/delete",
    notices: "/api/preview/static/notices",
    players: "/api/preview/static/players",
    ratingHistory: "/api/preview/static/rating-history",
    editableTournaments: "/api/preview/static/editable-tournaments",
    personalScope: "/api/preview/static/personal-scope",
    battleBatches: "/api/preview/static/battle-analysis/batches",
    tournamentPrefix: "/api/preview/static/tournaments/",
  });
});
