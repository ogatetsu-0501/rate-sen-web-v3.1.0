import type { ReactNode, Ref } from "react";

interface MatchEntryWorkflowPanelsProps {
  preliminary?: {
    label: "総当たり" | "予選";
    completed: number;
    total: number;
    isFinalized: boolean;
    standings?: ReactNode;
  };
  finalPlacementLabel?: string;
  isTournamentFinalized: boolean;
  actionsDisabled: boolean;
  preliminaryTriggerRef: Ref<HTMLButtonElement>;
  onConfirmPreliminary: () => void;
  onFinalize: () => void;
}

/** 確定手順を表示する。順位計算、確認、保存の実行は親と既存業務処理に任せる。 */
export function MatchEntryWorkflowPanels({
  preliminary, finalPlacementLabel, isTournamentFinalized,
  actionsDisabled, preliminaryTriggerRef, onConfirmPreliminary, onFinalize,
}: MatchEntryWorkflowPanelsProps) {
  return (
    <>
      {preliminary && (
        <div className="workflow-panel">
          <div>
            <strong>{preliminary.label}</strong>
            <span>{preliminary.completed}/{preliminary.total}試合</span>
            {!preliminary.isFinalized && <p className="field-note">勝利数・得失点差・合計得点の順。同率時は同率者間の3項目を、順位差がつくたびに勝利数から再判定し、最後にじゃんけん。</p>}
          </div>
          {!preliminary.isFinalized ? (
            <button className="secondary-action" type="button" disabled={actionsDisabled} ref={preliminaryTriggerRef} onClick={onConfirmPreliminary}>
              {preliminary.label}順位を確認・確定
            </button>
          ) : (
            <span className="complete-label">順位確定済み</span>
          )}
        </div>
      )}

      {preliminary?.standings}

      {finalPlacementLabel !== undefined && (
        <div className="publish-panel">
          <div>
            <strong>1〜4位を自動確定できます</strong>
            <p>{finalPlacementLabel}</p>
          </div>
          <button className="primary-action" type="button" disabled={actionsDisabled} onClick={onFinalize}>
            大会を確定してレートを更新
          </button>
        </div>
      )}

      {isTournamentFinalized && (
        <p className="published-message">この大会は確定済みです。</p>
      )}
    </>
  );
}
