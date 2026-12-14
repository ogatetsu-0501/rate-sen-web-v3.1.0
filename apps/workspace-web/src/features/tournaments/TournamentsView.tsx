import { formErrorMessage } from "@shared/formErrorMessage";
import { useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { currentTimestamp } from "@shared/date";
import type {
  PreliminaryGroupName,
  PreliminaryLeagueCount,
  PlayerRecord,
  RatingState,
  TournamentFormat,
  TournamentRecord,
} from "@shared/types";
import { automaticTournamentPlan } from "@core/tournament-plan";
import { validateTournament } from "@core/validation";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { BlankLeagueTemplatePanel } from "./BlankLeagueTemplatePanel";
import { TournamentList } from "./TournamentList";
import { tournamentSelectionOptions } from "./tournamentSelectionOptions";
import { TournamentCreateForm } from "./TournamentCreateForm";
import { TournamentManagersPanel } from "./TournamentManagersPanel";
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
  tournamentStructureLabel,
} from "./tournamentFormModel";
import {
  defaultTournamentLeagueDraft,
  drawTournamentGroups,
  nextTournamentParticipants,
  setTournamentGroupSlot,
} from "./tournamentGroupDraft";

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
    participantCount,
    hasPreliminary,
    hasValidMatchCounts,
  } = createDraft;
  const controlledEditId = mode === "edit" ? selectedTournamentId : undefined;
  const managers = useTournamentManagers(isSuperAdmin, onUpdateManagers, setError, `${mode}:${controlledEditId ?? ""}`);
  const {
    editBundle, setEditTournamentId, setEditParticipantIds, setEditGroupAssignments,
    setEditTournamentFormat, setEditTournamentSeedPlayerIds, setEditLeagueCount, ...editDraft
  } = useTournamentEditDraft({
    tournaments, mode, selectedTournamentId, canEditTournament, onOpen, setError,
    resetManagers: managers.resetManagers,
  });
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
    editParticipantSelectionLimit,
    selectEditTournament,
  } = editDraft;

  // 編集フォームの大会選択には、対戦データを渡さず表示用の値だけを渡します。
  const tournamentOptions = useMemo(() => mode === "create" ? [] : tournamentSelectionOptions(tournaments), [mode, tournaments]);
  const tournamentListItems = mode === "create" ? [] : tournaments.map(({ tournament }) => ({
    id: tournament["tournament-id"],
    heldOn: tournament["held-on"],
    name: tournament["tournament-name"],
    participantCount: tournament["participant-ids"].length,
    structureLabel: tournamentStructureLabel(tournament),
    isFinalized: !!tournament["finalized-at"],
    isEditable: !canEditTournament || canEditTournament(tournament),
  }));
  const editSubmissionGeneration = useRef(0);
  useLayoutEffect(() => () => {
    // 編集中の大会が変わった場合、古い応答を新しいフォームのエラーにしない。
    editSubmissionGeneration.current += 1;
  }, [mode, controlledEditId, editTournamentId]);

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

  async function handleUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editBundle) {
      return;
    }
    setError("");
    const generation = ++editSubmissionGeneration.current;
    try {
      const prepared = prepareTournamentUpdate({
        currentTournament: editBundle.tournament, editTournamentId, editName, editHeldOn, editParticipantIds,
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
      if (editSubmissionGeneration.current !== generation) return;
      setError(formErrorMessage(caughtError, "大会情報を更新できませんでした。"));
    }
  }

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
      setEditTournamentId(tournament["tournament-id"]);
      resetCreateDraft();
    } catch (caughtError) {
      setCreateError(formErrorMessage(caughtError, "作成できませんでした。"));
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
            items={tournamentListItems}
            isBusy={isBusy}
            onOpen={onOpen}
            onEdit={selectEditTournament}
            onDelete={async id => {
              const target = tournaments.find(({ tournament }) => tournament["tournament-id"] === id);
              if (target) await onDelete(target);
            }}
          />
        </div>}

        {mode !== "edit" && (
          <TournamentCreateForm
            draft={createDraft} players={players}
            isBusy={isBusy} error={createError} onSubmit={handleCreate}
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
          draft={editDraft}
          managerControls={isSuperAdmin && onUpdateManagers ? (
            <TournamentManagersPanel
              createdByUid={editBundle.tournament["created-by-uid"]}
              adminUsers={managers.adminUsers}
              adminUsersError={managers.adminUsersError}
              editOwnerUid={managers.editOwnerUid}
              editManagerUids={managers.editManagerUids}
              isBusy={isBusy}
              onOwnerChange={managers.changeOwner}
              onManagerChange={managers.changeManager}
              onSave={() => managers.saveManagers(editBundle.tournament["tournament-id"])}
            />
          ) : undefined}
          players={players} tournamentOptions={tournamentOptions} tournament={editBundle.tournament}
          submitLabel={mode === "all" ? "大会情報を保存" : "大会設定の変更を反映"} error={error} isBusy={isBusy}
          changeEditTournamentFormat={changeEditTournamentFormat} changeEditLeagueCount={changeEditLeagueCount}
          toggleEditParticipant={toggleEditParticipant} drawEditGroupAssignments={drawEditGroupAssignments}
          assignEditPlayerToGroupSlot={assignEditPlayerToGroupSlot} onSubmit={handleUpdate}
        />
      )}
    </section>
  );
}
