import { TournamentSelect } from "./TournamentSelect";
import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";
import { useMemo } from "react";
import type { FormEvent, ReactNode } from "react";
import { defaultFinalsAdvanceCounts } from "@core/finalsSettings";
import type { PlayerRecord, PreliminaryGroupName, PreliminaryLeagueCount, TournamentFormat, TournamentRecord } from "@shared/types";
import type { TournamentSelectionOption } from "./types";
import { GroupAssignmentEditor } from "./GroupAssignmentEditor";
import { useGroupParticipantOptions } from "./useGroupParticipantOptions";
import { TournamentFinalsControls } from "./TournamentFinalsControls";
import { TournamentIdentityFields } from "./TournamentIdentityFields";
import { TournamentSeedModeControl } from "./TournamentSeedModeControl";
import { TournamentPreliminaryControls } from "./TournamentPreliminaryControls";
import { TournamentTransferGuide } from "./TournamentTransferGuide";
import { formatCapacityPreview, PLACEMENT_RATING_PROTECTION_TEXT, ROUND_ROBIN_FINAL_RESULT_NOTE, preliminaryFormOptions } from "./tournamentFormModel";
import type { useTournamentEditDraft } from "./useTournamentEditDraft";

interface TournamentEditFormProps {
  draft: Omit<ReturnType<typeof useTournamentEditDraft>,
    "editBundle" | "setEditTournamentId" | "setEditParticipantIds" | "setEditGroupAssignments" |
    "setEditTournamentFormat" | "setEditTournamentSeedPlayerIds" | "setEditLeagueCount">;
  managerControls?: ReactNode;
  players: PlayerRecord[];
  tournament: TournamentRecord;
  tournamentOptions: readonly TournamentSelectionOption[];
  submitLabel: string;
  error: string;
  isBusy: boolean;
  changeEditTournamentFormat: (format: TournamentFormat) => void;
  changeEditLeagueCount: (count: PreliminaryLeagueCount) => void;
  toggleEditParticipant: (playerId: string) => void;
  drawEditGroupAssignments: () => void;
  assignEditPlayerToGroupSlot: (group: PreliminaryGroupName, slotIndex: number, playerId: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function TournamentEditForm({
  draft, managerControls, players, tournament, tournamentOptions, submitLabel, error, isBusy,
  changeEditTournamentFormat, changeEditLeagueCount,
  toggleEditParticipant, drawEditGroupAssignments, assignEditPlayerToGroupSlot, onSubmit,
}: TournamentEditFormProps) {
  const {
    editTournamentId,
    editName,
    setEditName,
    editHeldOn,
    setEditHeldOn,
    editParticipantIds,
    editGroupAssignments,
    editTournamentFormat,
    editTournamentSeedPlayerIds,
    editRatingPrioritySeeding,
    setEditRatingPrioritySeeding,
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
    setEditFinalsThirdPlaceMatch,
    editCollectBeyData,
    setEditCollectBeyData,
    editGrantsNextPlacementRatingProtection,
    setEditGrantsNextPlacementRatingProtection,
    editPlacements,
    setEditPlacements,
    editParticipantSelectionLimit,
    selectEditTournament,
  } = draft;
  const selectedParticipantIds = new Set(editParticipantIds);
  const isAtParticipantLimit = editParticipantIds.length >= editParticipantSelectionLimit;
  const playerNameById = useMemo(() => {
    const names = new Map<string, string>();
    for (const player of players) {
      const id = player["management-id"];
      if (!names.has(id)) names.set(id, player["player-name"]);
    }
    return names;
  }, [players]);
  const hasPreliminary = editTournamentFormat !== "tournament-only";
  const hasFinalTournament = editTournamentFormat !== "league-only";
  const editDefaultFinalsCounts = defaultFinalsAdvanceCounts(
    editLeagueCount, editFinalsMode, editParticipantIds.length,
  );
  const editParticipantCount = editParticipantIds.length;
  const {
    capacities: editLeagueCapacities,
    availableLeagueCounts: editAvailableLeagueCounts,
    leagueSizes: editLeagueSizes,
  } = useMemo(
    () => preliminaryFormOptions(editParticipantCount, editLeagueCount, editTournamentFormat),
    [editParticipantCount, editLeagueCount, editTournamentFormat],
  );
  const groupParticipantOptions = useGroupParticipantOptions(players, editParticipantIds, hasPreliminary);
  return (
    <form className="editor-card tournament-edit-card" onSubmit={onSubmit}>
      <div className="section-heading">
        <div>
          <p className="section-kicker">EDIT TOURNAMENT</p>
          <h3>大会情報を修正</h3>
        </div>
        <TournamentSelect ariaLabel="修正する大会" value={editTournamentId}
          options={tournamentOptions} onChange={selectEditTournament} />
      </div>
      {managerControls}
      <div className="form-grid">
        <TournamentIdentityFields
          name={editName}
          heldOn={editHeldOn}
          format={editTournamentFormat}
          onNameChange={setEditName}
          onHeldOnChange={setEditHeldOn}
          onFormatChange={changeEditTournamentFormat}
        />
        {!hasPreliminary && (
          <TournamentSeedModeControl enabled={editRatingPrioritySeeding} onChange={setEditRatingPrioritySeeding} />
        )}
        {hasPreliminary && (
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
        {hasPreliminary && hasFinalTournament && (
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
      {hasFinalTournament && (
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
        <span>{PLACEMENT_RATING_PROTECTION_TEXT.label}</span>
      </label>
      <p className="field-note">
        {PLACEMENT_RATING_PROTECTION_TEXT.note}
      </p>
      {hasPreliminary ? (
        <p className="field-note">
          {formatCapacityPreview(editParticipantIds.length, editLeagueCount)}。大会形式を変えると対戦構造を再生成します。
          {editTournamentFormat === "league-only" ? ROUND_ROBIN_FINAL_RESULT_NOTE : ""}
        </p>
      ) : (
        <p className="field-note">
          {editRatingPrioritySeeding ? "1500以下を均等抽選する段階シード方式です。" : "レート順の標準シード配置です。"}
          参加者・開催日・シード方式を変更した場合は、保存時に組み分け用レートからシードを再計算します。
        </p>
      )}
      <fieldset className="participant-fieldset">
        <legend>参加者（{editParticipantIds.length}名）</legend>
        <div className="participant-grid">
          {players.map((player) => {
            const playerId = player["management-id"];
            const isSelected = selectedParticipantIds.has(playerId);
            return (
              <label className="participant-option" key={playerId}>
                <input
                  type="checkbox"
                  checked={isSelected}
                  disabled={!isSelected && isAtParticipantLimit}
                  onChange={() => toggleEditParticipant(playerId)}
                />
                <span>{playerId}｜{player["player-name"]}{player["is-active"] ? "" : "（無効）"}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      {hasPreliminary && (
        <GroupAssignmentEditor
          assignments={editGroupAssignments}
          participantOptions={groupParticipantOptions}
          description="大会作成時と同じ組み分けレート・境界抽選でA/B/C…へ再配置できます。配置を変えると対戦構造を再生成します。"
          actionLabel="抽選して再配置"
          onDraw={drawEditGroupAssignments}
          onAssign={assignEditPlayerToGroupSlot}
        />
      )}
      <TournamentTransferGuide tournament={tournament} players={players} />
      {!hasPreliminary && (
        <fieldset className="participant-fieldset">
          <legend>トーナメントシード</legend>
          {!!editTournamentSeedPlayerIds.length ? (
            <ol>
              {editTournamentSeedPlayerIds.map((playerId, index) => (
                <li key={playerId}>
                  {index + 1}位シード｜{playerNameById.get(playerId) ?? playerId}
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
                    {playerNameById.get(playerId) ?? playerId}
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
      {<WorkspaceFormError message={error} />}
      <button className="primary-action" type="submit" disabled={isBusy}>{submitLabel}</button>
    </form>
  );
}
