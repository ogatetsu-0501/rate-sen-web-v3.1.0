import { formatPercentValue } from "@shared/numberDisplay";
import { SIDE_LABELS } from "./battleAnalysisDisplay";

/** 左ベイの予測から左右を表示する。0%と予測なしは別の値として扱う。 */
export function BattleWinRatePair({ leftWinRate }: { leftWinRate: number | null }) {
  const rightWinRate = leftWinRate === null ? null : 100 - leftWinRate;
  return (
    <div className="battle-analysis__prediction">
      <div><small>{SIDE_LABELS.left}の予測勝率</small><strong>{formatPercentValue(leftWinRate)}</strong></div>
      <div><small>{SIDE_LABELS.right}の予測勝率</small><strong>{formatPercentValue(rightWinRate)}</strong></div>
    </div>
  );
}
