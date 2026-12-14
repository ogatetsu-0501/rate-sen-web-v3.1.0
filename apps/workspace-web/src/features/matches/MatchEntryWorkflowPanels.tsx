import type { Ref } from "react";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { ConfirmedPreliminaryStandings } from "./ConfirmedPreliminaryStandings";
import type { summarizeMatchEntryProgress } from "./matchEntryProgress";

interface MatchEntryWorkflowPanelsProps {
  bundle: TournamentBundle;
  progress: ReturnType<typeof summarizeMatchEntryProgress>;
  actionsDisabled: boolean;
  preliminaryTriggerRef: Ref<HTMLButtonElement>;
  nameForPlayer: (id: string) => string;
  onConfirmPreliminary: () => void;
  onFinalize: () => void;
}

/** 確定手順を表示する。順位計算、確認、保存の実行は親と既存業務処理に任せる。 */
export function MatchEntryWorkflowPanels({
  bundle, progress, actionsDisabled, preliminaryTriggerRef, nameForPlayer, onConfirmPreliminary, onFinalize,
}: MatchEntryWorkflowPanelsProps) {
  const { tournamentFormat, hasPreliminary, preliminaryCount, completedPreliminaryCount, placements, canFinalizeTournament } = progress;
  return (
    <>
      {hasPreliminary && (
        <div className="workflow-panel">
          <div>
            <strong>{tournamentFormat === "league-only" ? "総当たり" : "予選"}</strong>
            <span>{completedPreliminaryCount}/{preliminaryCount}試合</span>
          </div>
          {!bundle.tournament["preliminary-finalized-at"] ? (
            <button className="secondary-action" type="button" disabled={actionsDisabled} ref={preliminaryTriggerRef} onClick={onConfirmPreliminary}>
              {tournamentFormat === "league-only" ? "総当たり順位を確認・確定" : "予選順位を確認・確定"}
            </button>
          ) : (
            <span className="complete-label">順位確定済み</span>
          )}
        </div>
      )}

      {hasPreliminary && !!bundle.tournament["preliminary-finalized-at"] && (
        <ConfirmedPreliminaryStandings tournament={bundle.tournament} matches={bundle.matches}
          nameForPlayer={nameForPlayer} />
      )}

      {canFinalizeTournament && (
        <div className="publish-panel">
          <div>
            <strong>1〜4位を自動確定できます</strong>
            <p>{placements.map((playerId, index) => `${index + 1}位 ${nameForPlayer(playerId)}`).join(" / ")}</p>
          </div>
          <button className="primary-action" type="button" disabled={actionsDisabled} onClick={onFinalize}>
            大会を確定してレートを更新
          </button>
        </div>
      )}

      {!!bundle.tournament["finalized-at"] && (
        <p className="published-message">この大会は確定済みです。</p>
      )}
    </>
  );
}
