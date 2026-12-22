import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";
import { memo, useMemo } from "react";
import type { FormEvent } from "react";
import { MAX_TOURNAMENT_ONLY_PARTICIPANTS, MIN_PARTICIPANTS } from "@shared/constants";
import type { PlayerRecord } from "@shared/types";
import { defaultFinalsAdvanceCounts } from "@core/finalsSettings";
import { GroupAssignmentEditor } from "./GroupAssignmentEditor";
import { useGroupParticipantOptions } from "./useGroupParticipantOptions";
import { TournamentFinalsControls } from "./TournamentFinalsControls";
import { TournamentIdentityFields } from "./TournamentIdentityFields";
import { TournamentSeedModeControl } from "./TournamentSeedModeControl";
import { TournamentPreliminaryControls } from "./TournamentPreliminaryControls";
import { formatCapacityPreview, PLACEMENT_RATING_PROTECTION_TEXT, ROUND_ROBIN_FINAL_RESULT_NOTE } from "./tournamentFormModel";
import type { useTournamentCreateDraft } from "./useTournamentCreateDraft";

interface TournamentCreateFormProps {
  draft: ReturnType<typeof useTournamentCreateDraft>["formDraft"];
  players: PlayerRecord[];
  error: string;
  isBusy: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

interface CreateParticipantPickerProps {
  players: PlayerRecord[];
  participantIds: string[];
  limit: number;
  onToggle: (playerId: string) => void;
}

// 大会名や開催日の変更だけでは、参加者一覧を作り直しません。
const CreateParticipantPicker = memo(function CreateParticipantPicker({
  players, participantIds, limit, onToggle,
}: CreateParticipantPickerProps) {
  const selectedParticipantIds = new Set(participantIds);
  const isAtParticipantLimit = participantIds.length >= limit;
  return (
  <fieldset className="participant-fieldset">
    <legend>参加者（{participantIds.length}名）</legend>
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
              onChange={() => onToggle(playerId)}
            />
            <span>{playerId}｜{player["player-name"]}</span>
          </label>
        );
      })}
    </div>
  </fieldset>
  );
});

export function TournamentCreateForm({
  draft, players, error, isBusy, onSubmit,
}: TournamentCreateFormProps) {
  const activePlayers = useMemo(() => players.filter(player => player["is-active"]), [players]);
  const {
    name,
    setName,
    heldOn,
    setHeldOn,
    participantIds,
    groupAssignments,
    tournamentFormat,
    ratingPrioritySeeding,
    setRatingPrioritySeeding,
    leagueCount,
    matchCount,
    matchCountsByLeagueSize,
    finalsMode,
    changeFinalsMode,
    finalsCounts,
    setFinalsCounts,
    finalsThirdPlaceMatch,
    setFinalsThirdPlaceMatch,
    collectBeyData,
    setCollectBeyData,
    grantsNextPlacementRatingProtection,
    setGrantsNextPlacementRatingProtection,
    participantCount,
    participantSelectionLimit,
    hasPreliminary,
    hasFinalTournament,
    createLeagueCapacities,
    availableLeagueCounts,
    leagueSizes,
    hasValidMatchCounts,
    changeTournamentFormat,
    toggleParticipant,
    assignPlayerToGroupSlot,
    drawGroupAssignments,
  } = draft;
  const createDefaultFinalsCounts = defaultFinalsAdvanceCounts(leagueCount, finalsMode, participantCount);
  const hasTooFewParticipants = participantCount < MIN_PARTICIPANTS;
  const isGroupAssignmentVisible = hasPreliminary && !hasTooFewParticipants;
  const groupParticipantOptions = useGroupParticipantOptions(players, participantIds, isGroupAssignmentVisible);
  const isOverParticipantLimit = participantCount > participantSelectionLimit;
  const hasReadyPreliminarySchedule = !hasPreliminary || hasValidMatchCounts;
  const canSubmit = !isBusy && !hasTooFewParticipants
    && !isOverParticipantLimit && hasReadyPreliminarySchedule;

  let submitLabel = "シードを確定して大会を作成";
  if (isBusy) submitLabel = "作成中…";
  else if (hasPreliminary) submitLabel = "配置を確定して大会を作成";
  return (
    <form className="editor-card" onSubmit={onSubmit}>
      <h3>新しい大会</h3>
      <div className="form-grid">
        <TournamentIdentityFields
          name={name}
          heldOn={heldOn}
          format={tournamentFormat}
          onNameChange={setName}
          onHeldOnChange={setHeldOn}
          onFormatChange={changeTournamentFormat}
        />
        {!hasPreliminary && (
          <TournamentSeedModeControl enabled={ratingPrioritySeeding} onChange={setRatingPrioritySeeding} />
        )}
        {hasPreliminary && (
          <TournamentPreliminaryControls
            leagueCount={leagueCount}
            availableLeagueCounts={availableLeagueCounts}
            leagueSizes={leagueSizes}
            matchCountsByLeagueSize={matchCountsByLeagueSize}
            matchCount={matchCount}
          />
        )}
        {hasPreliminary && hasFinalTournament && (
          <TournamentFinalsControls
            leagueCount={leagueCount}
            finalsMode={finalsMode}
            finalsCounts={finalsCounts}
            leagueCapacities={createLeagueCapacities}
            defaultFinalsCounts={createDefaultFinalsCounts}
            onModeChange={changeFinalsMode}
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
        <span>{PLACEMENT_RATING_PROTECTION_TEXT.label}</span>
      </label>
      <p className="field-note">
        {PLACEMENT_RATING_PROTECTION_TEXT.note}
      </p>
      {hasPreliminary ? (
        <p className="field-note">
          {formatCapacityPreview(participantCount, leagueCount)}。リーグ数と試合数は参加者のチェック人数から自動設定します。
          {tournamentFormat === "league-only" ? ROUND_ROBIN_FINAL_RESULT_NOTE : ""}
        </p>
      ) : (
        <p className="field-note">
          {ratingPrioritySeeding
            ? "1500以下は均等抽選し、1500超は上位ほど低レートと対戦・空き枠から最大2回戦免除。追加ラウンドは作りません。"
            : "参加者を組み分け用レートの高い順にシードし、1位と2位は決勝まで、1〜4位は準決勝まで当たらない配置にします。"}
          最大{MAX_TOURNAMENT_ONLY_PARTICIPANTS}名です。
        </p>
      )}

      <CreateParticipantPicker
        players={activePlayers}
        participantIds={participantIds}
        limit={participantSelectionLimit}
        onToggle={toggleParticipant}
      />

      {isGroupAssignmentVisible && (
        <GroupAssignmentEditor
          assignments={groupAssignments}
          participantOptions={groupParticipantOptions}
          description="現在レートを基準に、保護対象者だけ次回組み分け用レートを適用し、同レートとリーグ境界だけを抽選してA/B/C…へ配置します。抽選後も各枠は手動変更できます。"
          actionLabel="抽選して配置"
          onDraw={drawGroupAssignments}
          onAssign={assignPlayerToGroupSlot}
        />
      )}

      {<WorkspaceFormError message={error} />}
      <button
        className="primary-action"
        type="submit"
        disabled={!canSubmit}
      >
        {submitLabel}
      </button>
    </form>
  );
}
