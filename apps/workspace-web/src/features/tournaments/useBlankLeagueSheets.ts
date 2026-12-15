import { useState } from "react";
import { buildBlankLeagueTemplates } from "./blankTournamentTemplate";
import { normalizedFinalsMode } from "./tournamentFormModel";
import type { BlankLeagueSheetsOptions } from "./types";

export function useBlankLeagueSheets({
  hasPreliminary, participantCount, hasValidMatchCounts, leagueCount,
  matchCount, matchCountsByLeagueSize, finalsMode, setError,
}: BlankLeagueSheetsOptions) {
  const [blankLeagueTemplates, setBlankLeagueTemplates] = useState<
    ReturnType<typeof buildBlankLeagueTemplates>
  >([]);

  function createBlankLeagueSheets() {
    if (!hasPreliminary || !participantCount) {
      setBlankLeagueTemplates([]);
      return;
    }
    if (!hasValidMatchCounts) {
      setError("リーグ人数ごとの予選試合数を確認してください。");
      return;
    }

    try {
      const templates = buildBlankLeagueTemplates(
        participantCount,
        leagueCount,
        matchCount,
        matchCountsByLeagueSize,
        normalizedFinalsMode(leagueCount, finalsMode),
      );
      setBlankLeagueTemplates(templates);
      setError("");
    } catch (caughtError) {
      setBlankLeagueTemplates([]);
      setError(caughtError instanceof Error ? caughtError.message : "総当たり表を作成できませんでした。");
    }
  }

  function printBlankLeagueSheets() {
    document.body.classList.add("print-blank-league-template");
    try {
      window.print();
    } finally {
      document.body.classList.remove("print-blank-league-template");
    }
  }

  return { blankLeagueTemplates, setBlankLeagueTemplates, createBlankLeagueSheets, printBlankLeagueSheets };
}
