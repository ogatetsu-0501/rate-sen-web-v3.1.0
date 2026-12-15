import { useState } from "react";
import type { FormEvent } from "react";
import { currentTimestamp } from "@shared/date";
import { formErrorMessage } from "@shared/formErrorMessage";
import type { RatingState } from "@shared/types";
import { validateTournament } from "@core/validation";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { buildTournamentCreationRecord } from "./tournamentCreationModel";
import { createPreliminaryMatches } from "./tournamentEditingModel";
import { useTournamentCreateDraft } from "./useTournamentCreateDraft";

interface TournamentCreationOptions {
  ratingStates: Record<string, RatingState>;
  tournaments: TournamentBundle[];
  onCreate: (bundle: TournamentBundle) => Promise<void>;
  onCreated: (tournamentId: string) => void;
}

/** 作成用の入力を保持し、保存が成功したときだけ新規作成欄を初期化します。 */
export function useTournamentCreation({
  ratingStates, tournaments, onCreate, onCreated,
}: TournamentCreationOptions) {
  const [createError, setCreateError] = useState("");

  const { formDraft: createDraft, blankLeagueTemplates, createBlankLeagueSheets, printBlankLeagueSheets, resetCreateDraft } =
    useTournamentCreateDraft({ ratingStates, tournaments, setError: setCreateError });
  const {
    name,
    heldOn,
    participantIds,
    groupAssignments,
    tournamentFormat,
    leagueCount,
    matchCount,
    matchCountsByLeagueSize,
    finalsMode,
    finalsCounts,
    finalsThirdPlaceMatch,
    collectBeyData,
    grantsNextPlacementRatingProtection,
  } = createDraft;

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError("");
    try {
      const timestamp = currentTimestamp();
      const tournament = buildTournamentCreationRecord({
        name, heldOn, participantIds, groupAssignments, tournamentFormat,
        leagueCount, matchCount, matchCountsByLeagueSize, finalsMode, finalsCounts, finalsThirdPlaceMatch,
        collectBeyData, grantsNextPlacementRatingProtection, ratingStates,
        previousTournaments: tournaments.map((bundle) => bundle.tournament),
        timestamp,
      });

      validateTournament(tournament);
      const matches = createPreliminaryMatches(tournament, timestamp);
      await onCreate({ tournament, matches });
      onCreated(tournament["tournament-id"]);
      resetCreateDraft();
    } catch (caughtError) {
      setCreateError(formErrorMessage(caughtError, "作成できませんでした。"));
    }
  }

  return {
    createDraft, createError, handleCreate, blankLeagueTemplates, createBlankLeagueSheets, printBlankLeagueSheets,
  };
}
