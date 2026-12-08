import { useMemo, useState, type FormEvent } from "react";
import { MAX_TOURNAMENT_ONLY_PARTICIPANTS, PRELIMINARY_GROUPS } from "@shared/constants";
import { currentTimestamp } from "@shared/date";
import type {
  PreliminaryLeagueCount,
  PlayerRecord,
  RatingState,
  TournamentFormat,
  TournamentRecord,
} from "@shared/types";
import {
  MAX_AUTOMATIC_TOURNAMENT_PARTICIPANTS,
  assignPreliminaryGroups,
  automaticTournamentPlan,
  preliminaryAssignmentRatingStates,
  validateTournament,
} from "@core/index";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { BlankLeagueTemplatePanel } from "./BlankLeagueTemplatePanel";
import { TournamentList } from "./TournamentList";
import { TournamentCreateForm } from "./TournamentCreateForm";
import { TournamentEditForm } from "./TournamentEditForm";
import { createPreliminaryMatches } from "./tournamentEditingModel";
import { buildTournamentCreationRecord } from "./tournamentCreationModel";
import { buildTournamentUpdateSubmission, prepareTournamentUpdate } from "./tournamentUpdateModel";
import {
  createEmptyGroupAssignments,
} from "./blankTournamentTemplate";
import type { TournamentEditorMode, TournamentManagersUpdateInput, TournamentUpdateInput } from "./types";
import { useTournamentManagers } from "./useTournamentManagers";
import { useTournamentEditDraft } from "./useTournamentEditDraft";
import { useTournamentCreateDraft } from "./useTournamentCreateDraft";
import {
  defaultMatchCountsByLeagueSize,
  nextLeagueCount,
  normalizedFinalsMode,
} from "./tournamentFormModel";

interface TournamentsViewProps {
  players: PlayerRecord[];
  ratingStates: Record<string, RatingState>;
  tournaments: TournamentBundle[];
  isBusy: boolean;
  canEditTournament?: (tournament: TournamentRecord) => boolean;
  /** 管理者割り当て画面はスーパー管理者だけに表示します。 */
  isSuperAdmin?: boolean;
  onUpdateManagers?: (input: TournamentManagersUpdateInput) => Promise<void>;
  onCreate: (bundle: TournamentBundle) => Promise<void>;
  onOpen: (tournamentId: string) => void;
  onDelete: (bundle: TournamentBundle) => Promise<void>;
  onUpdate: (input: TournamentUpdateInput) => Promise<void>;
  mode?: TournamentEditorMode;
  selectedTournamentId?: string;
}

/** 大会作成、参加者選択、リーグ編成・試合数・決勝方式の設定を行います。 */
export function TournamentsView({
  players,
  ratingStates,
  tournaments,
  isBusy,
  canEditTournament,
  isSuperAdmin = false,
  onUpdateManagers,
  onCreate,
  onOpen,
  onDelete,
  onUpdate,
  mode = "all",
  selectedTournamentId,
}: TournamentsViewProps) {
  const [error, setError] = useState("");

  const createDraft = useTournamentCreateDraft({ ratingStates, tournaments, setError });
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
    blankLeagueTemplates,
    participantCount,
    hasPreliminary,
    hasValidMatchCounts,
    assignedPlayerIds,
    createBlankLeagueSheets,
    printBlankLeagueSheets,
    resetCreateDraft,
  } = createDraft;
  const managers = useTournamentManagers(isSuperAdmin, onUpdateManagers, setError);
  const editDraft = useTournamentEditDraft({
    tournaments, mode, selectedTournamentId, canEditTournament, onOpen, setError,
    resetManagers: managers.resetManagers,
  });
  const {
    editTournamentId,
    setEditTournamentId,
    editName,
    editHeldOn,
    editParticipantIds,
    setEditParticipantIds,
    editGroupAssignments,
    setEditGroupAssignments,
    editTournamentFormat,
    setEditTournamentFormat,
    editTournamentSeedPlayerIds,
    setEditTournamentSeedPlayerIds,
    editLeagueCount,
    setEditLeagueCount,
    editMatchCount,
    setEditMatchCount,
    editMatchCountsByLeagueSize,
    setEditMatchCountsByLeagueSize,
    editFinalsMode,
    setEditFinalsMode,
    editFinalsCounts,
    setEditFinalsCounts,
    editFinalsThirdPlaceMatch,
    editCollectBeyData,
    editGrantsNextPlacementRatingProtection,
    editPlacements,
    editBundle,
    selectEditTournament,
  } = editDraft;

  const activePlayers = useMemo(() => {
    return players.filter((player) => player["is-active"]);
  }, [players]);
  const editParticipantSelectionLimit = editTournamentFormat === "tournament-only"
    ? MAX_TOURNAMENT_ONLY_PARTICIPANTS
    : MAX_AUTOMATIC_TOURNAMENT_PARTICIPANTS;
  const editAssignedPlayerIds = useMemo(() => {
    return PRELIMINARY_GROUPS.flatMap((groupName) => {
      return editGroupAssignments[groupName] ?? [];
    }).filter((playerId) => !!playerId);
  }, [editGroupAssignments]);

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
    const isSelected = editParticipantIds.includes(playerId);
    if (!isSelected && editParticipantIds.length >= editParticipantSelectionLimit) {
      setError(`参加者は${editParticipantSelectionLimit}名までです。`);
      return;
    }
    const nextParticipantIds = isSelected
      ? editParticipantIds.filter((candidateId) => candidateId !== playerId)
      : [...editParticipantIds, playerId];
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
    const nextMatchCounts = defaultMatchCountsByLeagueSize(
      editParticipantIds.length,
      nextLeagueCount,
    );
    setEditMatchCountsByLeagueSize(nextMatchCounts);
    setEditMatchCount(Object.values(nextMatchCounts).at(0) ?? 0);
    setEditFinalsMode((current) => normalizedFinalsMode(nextLeagueCount, current));
    setEditFinalsCounts({});
    setEditGroupAssignments(createEmptyGroupAssignments(editParticipantIds.length, nextLeagueCount));
  }

  function assignEditPlayerToGroupSlot(
    groupName: (typeof PRELIMINARY_GROUPS)[number],
    slotIndex: number,
    playerId: string,
  ) {
    setEditGroupAssignments((current) => ({
      ...current,
      [groupName]: (current[groupName] ?? []).map((currentPlayerId, currentIndex) => {
        return currentIndex === slotIndex ? playerId : currentPlayerId;
      }),
    }));
  }

  /** 修正画面でも同じ境界抽選を使い、必要なら手動で各枠を微調整できます。 */
  function drawEditGroupAssignments() {
    if (!editParticipantIds.length) {
      return;
    }
    if (!editBundle) {
      return;
    }
    const assignmentRatingStates = preliminaryAssignmentRatingStates(
      editParticipantIds,
      ratingStates,
      tournaments.map((bundle) => bundle.tournament),
      {
        "tournament-id": editTournamentId,
        "held-on": editHeldOn,
        "created-at": editBundle.tournament["created-at"],
      },
    );
    setEditGroupAssignments(assignPreliminaryGroups(
      editParticipantIds,
      assignmentRatingStates,
      `edit-draw:${editTournamentId}:${crypto.randomUUID()}`,
      editLeagueCount,
    ));
    setError("");
  }

  async function handleUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editBundle) {
      return;
    }
    setError("");
    const prepared = prepareTournamentUpdate({
      currentTournament: editBundle.tournament, editTournamentId, editName, editHeldOn, editParticipantIds,
      editTournamentFormat, editTournamentSeedPlayerIds, editLeagueCount, editMatchCount,
      editMatchCountsByLeagueSize, editGroupAssignments, editFinalsMode, editFinalsCounts,
      editFinalsThirdPlaceMatch, editCollectBeyData, editGrantsNextPlacementRatingProtection,
      editPlacements, editAssignedPlayerIds, ratingStates,
      previousTournaments: tournaments.map((bundle) => bundle.tournament),
    });
    if ("error" in prepared) {
      setError(prepared.error);
      return;
    }
    try {
      const submission = buildTournamentUpdateSubmission(editBundle.tournament, prepared);
      if (submission.structureChanged) {
        const shouldReset = window.confirm(
          "大会形式を変更すると対戦構造・入力済み結果・順位確定を再生成します。確定済み大会は一度未確定へ戻り、公開対象から外してレートを再計算します。続けますか？",
        );
        if (!shouldReset) {
          return;
        }
      }
      await onUpdate(submission.update);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "大会情報を更新できませんでした。");
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const timestamp = currentTimestamp();
    const tournament = buildTournamentCreationRecord({
      name, heldOn, participantIds, assignedPlayerIds, groupAssignments, tournamentFormat,
      leagueCount, matchCount, matchCountsByLeagueSize, finalsMode, finalsCounts, finalsThirdPlaceMatch,
      collectBeyData, grantsNextPlacementRatingProtection, ratingStates,
      previousTournaments: tournaments.map((bundle) => bundle.tournament),
      timestamp,
    });

    try {
      validateTournament(tournament);
      const matches = createPreliminaryMatches(tournament, timestamp);
      await onCreate({ tournament, matches });
      setEditTournamentId(tournament["tournament-id"]);
      resetCreateDraft();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "作成できませんでした。");
    }
  }

  return (
    <section className="workspace-section" aria-labelledby="tournaments-title">
      <header className="section-heading">
        <div>
          <p className="section-kicker">TOURNAMENTS</p>
          <h2 id="tournaments-title">大会</h2>
        </div>
      </header>

      <div className={mode === "all" ? "split-layout" : "integrated-tournament-fields"}>
        {mode !== "create" && <div className="list-panel">
          <TournamentList
            tournaments={tournaments}
            isBusy={isBusy}
            canEditTournament={canEditTournament}
            onOpen={onOpen}
            onEdit={selectEditTournament}
            onDelete={onDelete}
          />
        </div>}

        {mode !== "edit" && (
          <TournamentCreateForm
            draft={createDraft} players={players} activePlayers={activePlayers}
            isBusy={isBusy} error={error} onSubmit={handleCreate}
          />
        )}
      </div>

      {mode === "all" && hasPreliminary && participantCount > 0 && (
        <BlankLeagueTemplatePanel
          blankLeagueTemplates={blankLeagueTemplates}
          hasValidMatchCounts={hasValidMatchCounts}
          createBlankLeagueSheets={createBlankLeagueSheets}
          printBlankLeagueSheets={printBlankLeagueSheets}
        />
      )}

      {mode !== "create" && !!editBundle && (
        <TournamentEditForm
          draft={editDraft} editBundle={editBundle} managers={managers}
          canManageTournament={isSuperAdmin && !!onUpdateManagers}
          players={players} tournaments={tournaments} mode={mode} error={error} isBusy={isBusy}
          editParticipantSelectionLimit={editParticipantSelectionLimit} editAssignedPlayerIds={editAssignedPlayerIds}
          changeEditTournamentFormat={changeEditTournamentFormat} changeEditLeagueCount={changeEditLeagueCount}
          toggleEditParticipant={toggleEditParticipant} drawEditGroupAssignments={drawEditGroupAssignments}
          assignEditPlayerToGroupSlot={assignEditPlayerToGroupSlot} onSubmit={handleUpdate}
        />
      )}
    </section>
  );
}
