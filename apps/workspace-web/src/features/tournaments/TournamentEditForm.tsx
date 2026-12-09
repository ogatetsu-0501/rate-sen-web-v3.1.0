import { useMemo, type FormEvent } from "react";
import { leagueCapacitiesFor, availablePreliminaryLeagueCounts } from "@core/league";
import { defaultFinalsAdvanceCounts } from "@core/finalsSettings";
import type { PlayerRecord, PreliminaryGroupName, PreliminaryLeagueCount, TournamentFormat } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { GroupAssignmentEditor } from "./GroupAssignmentEditor";
import { TournamentFinalsControls } from "./TournamentFinalsControls";
import { TournamentManagersPanel } from "./TournamentManagersPanel";
import { TournamentPreliminaryControls } from "./TournamentPreliminaryControls";
import { TournamentTransferGuide } from "./TournamentTransferGuide";
import { TOURNAMENT_FORMAT_LABELS, formatCapacityPreview, uniqueLeagueSizes } from "./tournamentFormModel";
import type { TournamentEditorMode } from "./types";
import type { useTournamentEditDraft } from "./useTournamentEditDraft";
import type { useTournamentManagers } from "./useTournamentManagers";

interface TournamentEditFormProps {
  draft: ReturnType<typeof useTournamentEditDraft>;
  editBundle: TournamentBundle;
  managers: ReturnType<typeof useTournamentManagers>;
  canManageTournament: boolean;
  players: PlayerRecord[];
  tournaments: TournamentBundle[];
  mode: TournamentEditorMode;
  error: string;
  isBusy: boolean;
  editParticipantSelectionLimit: number;
  editAssignedPlayerIds: string[];
  changeEditTournamentFormat: (format: TournamentFormat) => void;
  changeEditLeagueCount: (count: PreliminaryLeagueCount) => void;
  toggleEditParticipant: (playerId: string) => void;
  drawEditGroupAssignments: () => void;
  assignEditPlayerToGroupSlot: (group: PreliminaryGroupName, slotIndex: number, playerId: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function TournamentEditForm({
  draft, editBundle, managers, canManageTournament, players, tournaments, mode, error, isBusy,
  editParticipantSelectionLimit, editAssignedPlayerIds, changeEditTournamentFormat, changeEditLeagueCount,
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
    selectEditTournament,
  } = draft;
  const playerNameById = useMemo(() => {
    const names = new Map<string, string>();
    for (const player of players) {
      const id = player["management-id"];
      if (!names.has(id)) names.set(id, player["player-name"]);
    }
    return names;
  }, [players]);
  const editHasPreliminary = editTournamentFormat !== "tournament-only";
  const editHasFinalTournament = editTournamentFormat !== "league-only";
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
  return (
    <form className="editor-card tournament-edit-card" onSubmit={onSubmit}>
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
      {canManageTournament && (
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
      {!!error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-action" type="submit" disabled={isBusy}>{mode === "all" ? "大会情報を保存" : "大会設定の変更を反映"}</button>
    </form>
  );
}
