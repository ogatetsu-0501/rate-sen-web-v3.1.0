import type { FormEvent } from "react";
import type { PlayerRecord, TournamentFormat } from "@shared/types";
import { defaultFinalsAdvanceCounts } from "@core/finalsSettings";
import { GroupAssignmentEditor } from "./GroupAssignmentEditor";
import { TournamentFinalsControls } from "./TournamentFinalsControls";
import { TournamentPreliminaryControls } from "./TournamentPreliminaryControls";
import { TOURNAMENT_FORMAT_LABELS, formatCapacityPreview } from "./tournamentFormModel";
import type { useTournamentCreateDraft } from "./useTournamentCreateDraft";

interface TournamentCreateFormProps {
  draft: ReturnType<typeof useTournamentCreateDraft>;
  players: PlayerRecord[];
  activePlayers: PlayerRecord[];
  error: string;
  isBusy: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function TournamentCreateForm({
  draft, players, activePlayers, error, isBusy, onSubmit,
}: TournamentCreateFormProps) {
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
    changeLeagueCount,
  } = draft;
  const createDefaultFinalsCounts = defaultFinalsAdvanceCounts(leagueCount, finalsMode, participantCount);
  let submitLabel = "シードを確定して大会を作成";
  if (isBusy) submitLabel = "作成中…";
  else if (hasPreliminary) submitLabel = "配置を確定して大会を作成";
  return (
    <form className="editor-card" onSubmit={onSubmit}>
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
        {submitLabel}
      </button>
    </form>
  );
}
