import { useLayoutEffect, useRef } from "react";
import type { FormEvent } from "react";
import { formErrorMessage } from "@shared/formErrorMessage";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { buildTournamentUpdateSubmission, prepareTournamentUpdate } from "./tournamentUpdateModel";
import type { TournamentEditorMode, TournamentUpdateInput } from "./types";

type UpdateInput = Parameters<typeof prepareTournamentUpdate>[0];

interface TournamentEditSubmissionOptions {
  mode: TournamentEditorMode;
  controlledEditId: string | undefined;
  currentTournament: UpdateInput["currentTournament"] | undefined;
  draft: Omit<UpdateInput, "currentTournament" | "ratingStates" | "previousTournaments">;
  ratingStates: UpdateInput["ratingStates"];
  tournaments: TournamentBundle[];
  onUpdate: (input: TournamentUpdateInput) => Promise<void>;
  setError: (message: string) => void;
}

/** 編集対象ごとに入力を送信し、対戦構造を変える前は明示確認を取ります。 */
export function useTournamentEditSubmission({
  mode, controlledEditId, currentTournament, draft, ratingStates, tournaments, onUpdate, setError,
}: TournamentEditSubmissionOptions) {
  const {
    editTournamentId,
    editName,
    editHeldOn,
    editParticipantIds,
    editGroupAssignments,
    editTournamentFormat,
    editTournamentSeedPlayerIds,
    editLeagueCount,
    editMatchCount,
    editMatchCountsByLeagueSize,
    editFinalsMode,
    editFinalsCounts,
    editFinalsThirdPlaceMatch,
    editCollectBeyData,
    editGrantsNextPlacementRatingProtection,
    editPlacements,
  } = draft;
  const editSubmissionGeneration = useRef(0);
  useLayoutEffect(() => () => {
    // 編集中の大会が変わった場合、古い応答を新しいフォームのエラーにしない。
    editSubmissionGeneration.current += 1;
  }, [mode, controlledEditId, editTournamentId]);

  async function handleUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!currentTournament) {
      return;
    }
    setError("");
    const generation = ++editSubmissionGeneration.current;
    try {
      const prepared = prepareTournamentUpdate({
        currentTournament, editTournamentId, editName, editHeldOn, editParticipantIds,
        editTournamentFormat, editTournamentSeedPlayerIds, editLeagueCount, editMatchCount,
        editMatchCountsByLeagueSize, editGroupAssignments, editFinalsMode, editFinalsCounts,
        editFinalsThirdPlaceMatch, editCollectBeyData, editGrantsNextPlacementRatingProtection,
        editPlacements, ratingStates,
        previousTournaments: tournaments.map((bundle) => bundle.tournament),
      });
      if ("error" in prepared) {
        setError(prepared.error);
        return;
      }
      const submission = buildTournamentUpdateSubmission(currentTournament, prepared);
      if (submission.structureChanged) {
        const didConfirmStructureReset = window.confirm(
          "大会形式を変更すると対戦構造・入力済み結果・順位確定を再生成します。確定済み大会は一度未確定へ戻り、公開対象から外してレートを再計算します。続けますか？",
        );
        if (!didConfirmStructureReset) {
          return;
        }
      }
      await onUpdate(submission.update);
    } catch (caughtError) {
      if (editSubmissionGeneration.current !== generation) return;
      setError(formErrorMessage(caughtError, "大会情報を更新できませんでした。"));
    }
  }

  return handleUpdate;
}
