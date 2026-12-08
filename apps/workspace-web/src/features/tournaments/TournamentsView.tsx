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
  leagueCapacitiesFor,
  automaticTournamentPlan,
  availablePreliminaryLeagueCounts,
  availablePreliminaryMatchCountsForLeagueSize,
  preliminaryAssignmentRatingStates,
  validateTournament,
} from "@core/index";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { BlankLeagueTemplatePanel } from "./BlankLeagueTemplatePanel";
import { TournamentManagersPanel } from "./TournamentManagersPanel";
import { TournamentFinalsControls } from "./TournamentFinalsControls";
import { TournamentPreliminaryControls } from "./TournamentPreliminaryControls";
import { GroupAssignmentEditor } from "./GroupAssignmentEditor";
import { TournamentTransferGuide } from "./TournamentTransferGuide";
import { TournamentList } from "./TournamentList";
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
import { defaultFinalsAdvanceCounts } from "@core/finalsSettings";
import {
  TOURNAMENT_FORMAT_LABELS,
  defaultMatchCountsByLeagueSize,
  formatCapacityPreview,
  nextLeagueCount,
  normalizedFinalsMode,
  uniqueLeagueSizes,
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
  const {
    name,
    setName,
    heldOn,
    setHeldOn,
    participantIds,
    groupAssignments,
    tournamentFormat,
    leagueCount,
    matchCount,
    setMatchCount,
    matchCountsByLeagueSize,
    setMatchCountsByLeagueSize,
    finalsMode,
    setFinalsMode,
    finalsCounts,
    setFinalsCounts,
    finalsThirdPlaceMatch,
    setFinalsThirdPlaceMatch,
    collectBeyData,
    setCollectBeyData,
    grantsNextPlacementRatingProtection,
    setGrantsNextPlacementRatingProtection,
    blankLeagueTemplates,
    setBlankLeagueTemplates,
    participantCount,
    participantSelectionLimit,
    hasPreliminary,
    hasFinalTournament,
    createLeagueCapacities,
    availableLeagueCounts,
    leagueSizes,
    hasValidMatchCounts,
    assignedPlayerIds,
    changeTournamentFormat,
    toggleParticipant,
    assignPlayerToGroupSlot,
    drawGroupAssignments,
    createBlankLeagueSheets,
    printBlankLeagueSheets,
    changeLeagueCount,
    resetCreateDraft,
  } = useTournamentCreateDraft({ ratingStates, tournaments, setError });

  const managers = useTournamentManagers(isSuperAdmin, onUpdateManagers, setError);
  const {
    editTournamentId,
    setEditTournamentId,
    editName,
    setEditName,
    editHeldOn,
    setEditHeldOn,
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
    setEditFinalsThirdPlaceMatch,
    editCollectBeyData,
    setEditCollectBeyData,
    editGrantsNextPlacementRatingProtection,
    setEditGrantsNextPlacementRatingProtection,
    editPlacements,
    setEditPlacements,
    editBundle,
    selectEditTournament,
  } = useTournamentEditDraft({
    tournaments, mode, selectedTournamentId, canEditTournament, onOpen, setError,
    resetManagers: managers.resetManagers,
  });

  const activePlayers = useMemo(() => {
    return players.filter((player) => player["is-active"]);
  }, [players]);
  const editParticipantSelectionLimit = editTournamentFormat === "tournament-only"
    ? MAX_TOURNAMENT_ONLY_PARTICIPANTS
    : MAX_AUTOMATIC_TOURNAMENT_PARTICIPANTS;
  const editHasPreliminary = editTournamentFormat !== "tournament-only";
  const editHasFinalTournament = editTournamentFormat !== "league-only";
  const createDefaultFinalsCounts = defaultFinalsAdvanceCounts(leagueCount, finalsMode, participantCount);
  const editDefaultFinalsCounts = defaultFinalsAdvanceCounts(
    editLeagueCount, editFinalsMode, editParticipantIds.length,
  );
  const editLeagueCapacities = leagueCapacitiesFor(editParticipantIds.length, editLeagueCount);

  const editAvailableLeagueCounts = useMemo(() => {
    if (!editHasPreliminary) {
      return [];
    }
    if (editTournamentFormat === "league-only") {
      return [1] as PreliminaryLeagueCount[];
    }
    return availablePreliminaryLeagueCounts(editParticipantIds.length);
  }, [editHasPreliminary, editParticipantIds.length, editTournamentFormat]);
  const editLeagueSizes = useMemo(() => {
    return editHasPreliminary ? uniqueLeagueSizes(editParticipantIds.length, editLeagueCount) : [];
  }, [editHasPreliminary, editParticipantIds.length, editLeagueCount]);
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

        {mode !== "edit" && <form className="editor-card" onSubmit={handleCreate}>
          <h3>新しい大会</h3>
          <div className="form-grid">
            <label>
              <span>大会名</span>
              <input value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label>
              <span>開催日</span>
              <input type="date" value={heldOn} onChange={(event) => setHeldOn(event.target.value)} />
            </label>
            <label>
              <span>大会形式</span>
              <select
                value={tournamentFormat}
                onChange={(event) => changeTournamentFormat(event.target.value as TournamentFormat)}
              >
                {Object.entries(TOURNAMENT_FORMAT_LABELS).map(([value, label]) => (
                  <option value={value} key={value}>{label}</option>
                ))}
              </select>
            </label>
            {hasPreliminary && (
              <TournamentPreliminaryControls
                leagueCount={leagueCount}
                availableLeagueCounts={availableLeagueCounts}
                leagueSizes={leagueSizes}
                matchCountsByLeagueSize={matchCountsByLeagueSize}
                matchCount={matchCount}
                leagueCountDisabled
                matchCountsDisabled
                onLeagueCountChange={changeLeagueCount}
                onMatchCountChange={(sizeKey, nextCount) => {
                  setMatchCountsByLeagueSize((current) => ({ ...current, [sizeKey]: nextCount }));
                  setMatchCount(nextCount);
                  setBlankLeagueTemplates([]);
                }}
              />
            )}
            {hasPreliminary && hasFinalTournament && (
              <TournamentFinalsControls
                leagueCount={leagueCount}
                finalsMode={finalsMode}
                finalsCounts={finalsCounts}
                leagueCapacities={createLeagueCapacities}
                defaultFinalsCounts={createDefaultFinalsCounts}
                onModeChange={(nextMode) => {
                  setFinalsMode(nextMode);
                  setFinalsCounts({});
                  setBlankLeagueTemplates([]);
                }}
                onAdvancingChange={(groupName, count) => {
                  setFinalsCounts((current) => ({ ...current, [groupName]: count }));
                }}
              />
            )}
          </div>
          {hasFinalTournament && (
            <label className="tournament-setting-option">
              <input
                type="checkbox"
                checked={finalsThirdPlaceMatch}
                onChange={(event) => setFinalsThirdPlaceMatch(event.target.checked)}
              />
              <span>決勝トーナメントで3位決定戦を行う</span>
            </label>
          )}
          <label className="tournament-setting-option">
            <input
              type="checkbox"
              checked={collectBeyData}
              onChange={(event) => setCollectBeyData(event.target.checked)}
            />
            <span>ベイのデータを収集する（採用3ベイ登録・パーツ統計）</span>
          </label>
          {hasPreliminary && hasFinalTournament && (
            <p className="field-note">
              決勝進出人数は各リーグで設定できます。既定の人数は従来の固定配置を使用し、
              変更した場合は進出者をリーグ内順位優先のシード配置にします。合計2名以上で作成してください。
            </p>
          )}
          <label className="tournament-setting-option">
            <input
              type="checkbox"
              checked={grantsNextPlacementRatingProtection}
              onChange={(event) => setGrantsNextPlacementRatingProtection(event.target.checked)}
            />
            <span>次回組み分けレート保護</span>
          </label>
          <p className="field-note">
            ONの場合、この大会で開催前よりレートが下がった参加者は、次に参加する大会の自動組み分けで1回だけ開催前レートを使います。実レート・総当たり表・印刷物には表示しません。
          </p>
          {hasPreliminary ? (
            <p className="field-note">
              {formatCapacityPreview(participantCount, leagueCount)}。リーグ数と試合数は参加者のチェック人数から自動設定します。
              {tournamentFormat === "league-only" ? " 総当たり順位をそのまま最終順位にします。" : ""}
            </p>
          ) : (
            <p className="field-note">
              参加者を組み分け用レートの高い順にシードし、1位と2位は決勝まで、1〜4位は準決勝まで当たらない配置にします。最大32名です。
            </p>
          )}

          <fieldset className="participant-fieldset">
            <legend>参加者（{participantCount}名）</legend>
            <div className="participant-grid">
              {activePlayers.map((player) => (
                <label className="participant-option" key={player["management-id"]}>
                  <input
                    type="checkbox"
                    checked={participantIds.includes(player["management-id"])}
                    disabled={!participantIds.includes(player["management-id"]) && participantIds.length >= participantSelectionLimit}
                    onChange={() => toggleParticipant(player["management-id"])}
                  />
                  <span>{player["management-id"]}｜{player["player-name"]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {hasPreliminary && participantCount >= 2 && (
            <GroupAssignmentEditor
              leagueCount={leagueCount}
              assignments={groupAssignments}
              participantIds={participantIds}
              assignedPlayerIds={assignedPlayerIds}
              players={players}
              description="現在レートを基準に、保護対象者だけ次回組み分け用レートを適用し、同レートとリーグ境界だけを抽選してA/B/C…へ配置します。抽選後も各枠は手動変更できます。"
              actionLabel="抽選して配置"
              onDraw={drawGroupAssignments}
              onAssign={assignPlayerToGroupSlot}
            />
          )}

          {!!error && <p className="form-error" role="alert">{error}</p>}
          <button
            className="primary-action"
            type="submit"
            disabled={
              isBusy
              || participantCount < 2
              || participantCount > participantSelectionLimit
              || (hasPreliminary && !hasValidMatchCounts)
            }
          >
            {isBusy ? "作成中…" : hasPreliminary ? "配置を確定して大会を作成" : "シードを確定して大会を作成"}
          </button>
        </form>}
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
        <form className="editor-card tournament-edit-card" onSubmit={handleUpdate}>
          <div className="section-heading">
            <div>
              <p className="section-kicker">EDIT TOURNAMENT</p>
              <h3>大会情報を修正</h3>
            </div>
            <select value={editTournamentId} onChange={(event) => selectEditTournament(event.target.value)}>
              {tournaments.map((bundle) => (
                <option key={bundle.tournament["tournament-id"]} value={bundle.tournament["tournament-id"]}>
                  {bundle.tournament["held-on"]}｜{bundle.tournament["tournament-name"]}
                </option>
              ))}
            </select>
          </div>
          {isSuperAdmin && onUpdateManagers && (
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
          )}
          <div className="form-grid">
            <label><span>大会名</span><input value={editName} onChange={(event) => setEditName(event.target.value)} /></label>
            <label><span>開催日</span><input type="date" value={editHeldOn} onChange={(event) => setEditHeldOn(event.target.value)} /></label>
            <label>
              <span>大会形式</span>
              <select
                value={editTournamentFormat}
                onChange={(event) => changeEditTournamentFormat(event.target.value as TournamentFormat)}
              >
                {Object.entries(TOURNAMENT_FORMAT_LABELS).map(([value, label]) => (
                  <option value={value} key={value}>{label}</option>
                ))}
              </select>
            </label>
            {editHasPreliminary && (
              <TournamentPreliminaryControls
                leagueCount={editLeagueCount}
                availableLeagueCounts={editAvailableLeagueCounts}
                leagueSizes={editLeagueSizes}
                matchCountsByLeagueSize={editMatchCountsByLeagueSize}
                matchCount={editMatchCount}
                leagueCountDisabled={editTournamentFormat === "league-only"}
                onLeagueCountChange={changeEditLeagueCount}
                onMatchCountChange={(sizeKey, nextCount) => {
                  setEditMatchCountsByLeagueSize((current) => ({ ...current, [sizeKey]: nextCount }));
                  setEditMatchCount(nextCount);
                }}
              />
            )}
            {editHasPreliminary && editHasFinalTournament && (
              <TournamentFinalsControls
                leagueCount={editLeagueCount}
                finalsMode={editFinalsMode}
                finalsCounts={editFinalsCounts}
                leagueCapacities={editLeagueCapacities}
                defaultFinalsCounts={editDefaultFinalsCounts}
                isEditing
                onModeChange={(nextMode) => {
                  setEditFinalsMode(nextMode);
                  setEditFinalsCounts({});
                }}
                onAdvancingChange={(groupName, count) => {
                  setEditFinalsCounts((current) => ({ ...current, [groupName]: count }));
                }}
              />
            )}
          </div>
          {editHasFinalTournament && (
            <label className="tournament-setting-option">
              <input
                type="checkbox"
                checked={editFinalsThirdPlaceMatch}
                onChange={(event) => setEditFinalsThirdPlaceMatch(event.target.checked)}
              />
              <span>決勝トーナメントで3位決定戦を行う（修正）</span>
            </label>
          )}
          <label className="tournament-setting-option">
            <input
              type="checkbox"
              checked={editCollectBeyData}
              onChange={(event) => setEditCollectBeyData(event.target.checked)}
            />
            <span>ベイのデータを収集する（修正）</span>
          </label>
          <label className="tournament-setting-option">
            <input
              type="checkbox"
              checked={editGrantsNextPlacementRatingProtection}
              onChange={(event) => setEditGrantsNextPlacementRatingProtection(event.target.checked)}
            />
            <span>次回組み分けレート保護</span>
          </label>
          <p className="field-note">
            ONの場合、この大会で開催前よりレートが下がった参加者は、次に参加する大会の自動組み分けで1回だけ開催前レートを使います。実レート・総当たり表・印刷物には表示しません。
          </p>
          {editHasPreliminary ? (
            <p className="field-note">
              {formatCapacityPreview(editParticipantIds.length, editLeagueCount)}。大会形式を変えると対戦構造を再生成します。
              {editTournamentFormat === "league-only" ? " 総当たり順位をそのまま最終順位にします。" : ""}
            </p>
          ) : (
            <p className="field-note">
              レート順のシード配置です。参加者または開催日を変更した場合は、保存時に組み分け用レートからシードを再計算します。
            </p>
          )}
          <fieldset className="participant-fieldset">
            <legend>参加者（{editParticipantIds.length}名）</legend>
            <div className="participant-grid">
              {players.map((player) => (
                <label className="participant-option" key={player["management-id"]}>
                  <input
                    type="checkbox"
                    checked={editParticipantIds.includes(player["management-id"])}
                    disabled={!editParticipantIds.includes(player["management-id"]) && editParticipantIds.length >= editParticipantSelectionLimit}
                    onChange={() => toggleEditParticipant(player["management-id"])}
                  />
                  <span>{player["management-id"]}｜{player["player-name"]}{player["is-active"] ? "" : "（無効）"}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {editHasPreliminary && (
            <GroupAssignmentEditor
              leagueCount={editLeagueCount}
              assignments={editGroupAssignments}
              participantIds={editParticipantIds}
              assignedPlayerIds={editAssignedPlayerIds}
              players={players}
              description="大会作成時と同じ組み分けレート・境界抽選でA/B/C…へ再配置できます。配置を変えると対戦構造を再生成します。"
              actionLabel="抽選して再配置"
              onDraw={drawEditGroupAssignments}
              onAssign={assignEditPlayerToGroupSlot}
              keyPrefix="edit"
            />
          )}
          <TournamentTransferGuide tournament={editBundle.tournament} players={players} />
          {!editHasPreliminary && (
            <fieldset className="participant-fieldset">
              <legend>トーナメントシード</legend>
              {!!editTournamentSeedPlayerIds.length ? (
                <ol>
                  {editTournamentSeedPlayerIds.map((playerId, index) => (
                    <li key={playerId}>
                      {index + 1}位シード｜{players.find((player) => player["management-id"] === playerId)?.["player-name"] ?? playerId}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="field-note">保存時にレート順でシードを作成します。</p>
              )}
            </fieldset>
          )}
          <fieldset className="placement-fieldset">
            <legend>ベスト4（必要な場合だけ修正）</legend>
            <div className="form-grid form-grid--four">
              {["1位", "2位", "3位", "4位"].map((label, index) => (
                <label key={label}>
                  <span>{label}</span>
                  <select
                    value={editPlacements[index] ?? ""}
                    onChange={(event) => setEditPlacements((current) => current.map((value, currentIndex) => {
                      return currentIndex === index ? event.target.value : value;
                    }))}
                  >
                    <option value="">未設定</option>
                    {editParticipantIds.map((playerId) => (
                      <option value={playerId} key={playerId}>
                        {players.find((player) => player["management-id"] === playerId)?.["player-name"] ?? playerId}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="field-note">
            大会形式・参加者・組み分け・試合数など対戦構造に関わる設定を変更すると、大会を未確定へ戻して対戦を再生成します。
          </p>
          {!!error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-action" type="submit" disabled={isBusy}>{mode === "all" ? "大会情報を保存" : "大会設定の変更を反映"}</button>
        </form>
      )}
    </section>
  );
}
