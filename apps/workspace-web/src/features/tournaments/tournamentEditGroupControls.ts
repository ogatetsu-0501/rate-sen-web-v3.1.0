import { automaticTournamentPlan } from "@core/tournament-plan";
import type { PreliminaryGroupName, PreliminaryLeagueCount, RatingState, TournamentFormat } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { createEmptyGroupAssignments } from "./blankTournamentTemplate";
import { defaultMatchCountsByLeagueSize, nextLeagueCount, normalizedFinalsMode } from "./tournamentFormModel";
import {
  defaultTournamentLeagueDraft, drawTournamentGroups, nextTournamentParticipants, setTournamentGroupSlot,
} from "./tournamentGroupDraft";
import type { useTournamentEditDraft } from "./useTournamentEditDraft";

type EditGroupState = Pick<ReturnType<typeof useTournamentEditDraft>,
  "editBundle" | "editTournamentId" | "editHeldOn" | "editLeagueCount" | "editTournamentFormat" |
  "editParticipantIds" | "editParticipantSelectionLimit" | "setEditLeagueCount" | "setEditMatchCount" |
  "setEditMatchCountsByLeagueSize" | "setEditFinalsMode" | "setEditFinalsCounts" |
  "setEditGroupAssignments" | "setEditTournamentFormat" | "setEditTournamentSeedPlayerIds" |
  "setEditParticipantIds">;

interface TournamentEditGroupControlsInput {
  editState: EditGroupState;
  ratingStates: Record<string, RatingState>;
  tournaments: TournamentBundle[];
  setError: (message: string) => void;
}

/** 大会の編成操作を編集フォームの状態へ反映し、保存や通信は行いません。 */
export function createTournamentEditGroupControls({
  editState, ratingStates, tournaments, setError,
}: TournamentEditGroupControlsInput) {
  const {
    editBundle, editTournamentId, editHeldOn, editLeagueCount, editTournamentFormat,
    editParticipantIds, editParticipantSelectionLimit, setEditLeagueCount, setEditMatchCount,
    setEditMatchCountsByLeagueSize, setEditFinalsMode, setEditFinalsCounts,
    setEditGroupAssignments, setEditTournamentFormat, setEditTournamentSeedPlayerIds, setEditParticipantIds,
  } = editState;

  function updateEditFormat(
    nextParticipantIds: string[],
    requestedLeagueCount = editLeagueCount,
    requestedFormat = editTournamentFormat,
  ) {
    if (requestedFormat === "tournament-only") {
      setEditLeagueCount(1);
      setEditMatchCount(0);
      setEditMatchCountsByLeagueSize({});
      setEditFinalsMode("standard");
      setEditFinalsCounts({});
      setEditGroupAssignments({});
      return;
    }

    const selectedLeagueCount = requestedFormat === "league-only"
      ? 1
      : nextLeagueCount(nextParticipantIds.length, requestedLeagueCount);
    setEditLeagueCount(selectedLeagueCount);
    const nextMatchCounts = defaultMatchCountsByLeagueSize(
      nextParticipantIds.length,
      selectedLeagueCount,
    );
    setEditMatchCountsByLeagueSize(nextMatchCounts);
    setEditMatchCount(Object.values(nextMatchCounts).at(0) ?? 0);
    setEditFinalsMode((current) => normalizedFinalsMode(selectedLeagueCount, current));
    setEditFinalsCounts({});
    setEditGroupAssignments(createEmptyGroupAssignments(
      nextParticipantIds.length,
      selectedLeagueCount,
    ));
  }

  function changeEditTournamentFormat(nextFormat: TournamentFormat) {
    setEditTournamentFormat(nextFormat);
    setEditTournamentSeedPlayerIds([]);
    updateEditFormat(editParticipantIds, editLeagueCount, nextFormat);
    setError("");
  }

  function toggleEditParticipant(playerId: string) {
    const nextParticipantIds = nextTournamentParticipants(editParticipantIds, playerId, editParticipantSelectionLimit);
    if (!nextParticipantIds) {
      setError(`参加者は${editParticipantSelectionLimit}名までです。`);
      return;
    }
    setEditParticipantIds(nextParticipantIds);
    setEditTournamentSeedPlayerIds([]);

    if (editTournamentFormat === "tournament-only") {
      updateEditFormat(nextParticipantIds, 1, "tournament-only");
      return;
    }

    const plan = automaticTournamentPlan(nextParticipantIds.length);
    setEditTournamentFormat(plan["tournament-format"]);
    updateEditFormat(
      nextParticipantIds,
      plan["league-count"],
      plan["tournament-format"],
    );
  }

  function changeEditLeagueCount(nextLeagueCount: PreliminaryLeagueCount) {
    setEditLeagueCount(nextLeagueCount);
    const nextLeague = defaultTournamentLeagueDraft(editParticipantIds.length, nextLeagueCount);
    setEditMatchCountsByLeagueSize(nextLeague.matchCounts);
    setEditMatchCount(nextLeague.matchCount);
    setEditFinalsMode((current) => normalizedFinalsMode(nextLeagueCount, current));
    setEditFinalsCounts({});
    setEditGroupAssignments(nextLeague.assignments);
  }

  function assignEditPlayerToGroupSlot(
    groupName: PreliminaryGroupName,
    slotIndex: number,
    playerId: string,
  ) {
    setEditGroupAssignments((current) => setTournamentGroupSlot(current, groupName, slotIndex, playerId));
  }

  /** 修正画面でも同じ境界抽選を使い、必要なら手動で各枠を微調整できます。 */
  function drawEditGroupAssignments() {
    if (!editParticipantIds.length) {
      return;
    }
    if (!editBundle) {
      return;
    }
    setEditGroupAssignments(drawTournamentGroups({
      ids: editParticipantIds, ratingStates, tournaments, leagueCount: editLeagueCount,
      target: { "tournament-id": editTournamentId, "held-on": editHeldOn, "created-at": editBundle.tournament["created-at"] },
      seed: () => `edit-draw:${editTournamentId}:${crypto.randomUUID()}`,
    }));
    setError("");
  }

  return {
    changeEditTournamentFormat, changeEditLeagueCount, toggleEditParticipant,
    drawEditGroupAssignments, assignEditPlayerToGroupSlot,
  };
}
