import type { KeyboardEvent, Ref } from "react";
import { PRELIMINARY_GROUPS } from "@shared/constants";
import { preliminaryLeagueDisplayName } from "@shared/preliminary";
import type { PreliminaryGroupName, TournamentRecord } from "@shared/types";
import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";

interface JankenOrderDialogProps {
  titleRef: Ref<HTMLHeadingElement>;
  leagueCount: TournamentRecord["preliminary-league-count"];
  orders: Readonly<Partial<Record<PreliminaryGroupName, readonly (readonly string[])[]>>>;
  nameForPlayer: (playerId: string) => string;
  errorMessage: string;
  canConfirm: boolean;
  onClose: () => void;
  onConfirm: () => void;
  onMove: (groupName: PreliminaryGroupName, tieIndex: number, index: number, direction: -1 | 1, control: HTMLButtonElement) => void;
}

/** 対戦入力の保存状態を変えず、同率者の並べ替え表示とダイアログ内操作を担当する。 */
export function JankenOrderDialog({
  titleRef, leagueCount, orders, nameForPlayer, errorMessage, canConfirm, onClose, onConfirm, onMove,
}: JankenOrderDialogProps) {
  function handleJankenKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;

    // 操作できない並べ替えボタンは、移動先に含めない。
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
    const current = buttons.findIndex(button => button === document.activeElement);
    const next = event.shiftKey
      ? buttons[(current <= 0 ? buttons.length : current) - 1]
      : buttons[(current + 1) % buttons.length];
    if (!next) return;
    event.preventDefault();
    next.focus();
  }

  return (
  <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="janken-title" onKeyDown={handleJankenKeys}>
    <div className="modal-card">
      <h2 id="janken-title" ref={titleRef} tabIndex={-1}>じゃんけん後の順</h2>
      <p>最後まで同率になった選手を、同率組ごとに紙で決めた上位順へ並べてください。</p>
      {PRELIMINARY_GROUPS.map((groupName) => {
        const ties = orders[groupName] ?? [];
        if (!ties.length) {
          return null;
        }
        return (
          <div className="janken-group" key={groupName}>
            <h3>{preliminaryLeagueDisplayName(leagueCount, groupName)}</h3>
            {ties.map((playerIds, tieIndex) => (
              <div key={playerIds.slice().sort().join(":")}>
                {ties.length > 1 && <h4>同率組 {tieIndex + 1}</h4>}
                {playerIds.map((playerId, index) => (
                  <div className="janken-row" key={playerId}>
                    <span>{index + 1}</span>
                    <strong>{nameForPlayer(playerId)}</strong>
                    <button type="button" disabled={!index}
                      aria-label={`${nameForPlayer(playerId)}を上へ`}
                      onClick={(event) => onMove(groupName, tieIndex, index, -1, event.currentTarget)}>↑</button>
                    <button type="button" disabled={index === playerIds.length - 1}
                      aria-label={`${nameForPlayer(playerId)}を下へ`}
                      onClick={(event) => onMove(groupName, tieIndex, index, 1, event.currentTarget)}>↓</button>
                  </div>
                ))}
              </div>
            ))}
          </div>
        );
      })}
      <WorkspaceFormError message={errorMessage} />
      <div className="modal-actions">
        <button className="secondary-action" type="button" onClick={onClose}>戻る</button>
        <button className="primary-action" type="button" disabled={!canConfirm} onClick={onConfirm}>この順で確定</button>
      </div>
    </div>
  </div>
  );
}
