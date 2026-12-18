import { availablePreliminaryLeagueCounts, leagueCapacitiesFor } from "@core/league";
import type { TournamentFormat } from "@shared/types";
import { expect, it } from "vitest";
import { preliminaryFormOptions } from "../tournamentFormModel";

const formats = ["league-and-tournament", "league-only", "tournament-only"] as const satisfies readonly TournamentFormat[];

it("作成・修正とも0〜32人のリーグ人数と試合設定候補を従来どおり返す", () => {
  for (let count = 0; count <= 32; count++) {
    for (const leagueCount of [1, 2, 3] as const) {
      for (const format of formats) {
        const capacities = leagueCapacitiesFor(count, leagueCount);
        const hasPreliminary = format !== "tournament-only";
        const leagueSizes = hasPreliminary
          ? [...new Set(leagueCapacitiesFor(count, leagueCount))].sort((left, right) => right - left)
          : [];
        let availableLeagueCounts: readonly number[] = [];
        if (format === "league-and-tournament") availableLeagueCounts = availablePreliminaryLeagueCounts(count);
        if (format === "league-only") availableLeagueCounts = [1];
        expect(preliminaryFormOptions(count, leagueCount, format)).toEqual({
          capacities, availableLeagueCounts, leagueSizes,
        });
      }
    }
  }
});
