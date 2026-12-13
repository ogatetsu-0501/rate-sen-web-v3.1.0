import { PublicFormError } from "@public/components/PublicFormError";
import type { BeyDefinition, PartsData } from "@shared/types";
import { ANALYSIS_FEATURE_TYPES, BEY_FEATURE_LABELS, MAX_TARGET_POINTS, type calculateFinishDistribution, type compareBattleFeatures } from "./battleAnalysis";
import { beyLabel, percentage, SIDE_LABELS, signedDifference } from "./battleAnalysisDisplay";
import { BattleFinishDistributionTable } from "./BattleFinishDistribution";

interface BattlePredictionPanelProps {
  leftBey: BeyDefinition;
  rightBey: BeyDefinition;
  parts: PartsData;
  targetPointsInput: string;
  setTargetPointsInput: (value: string) => void;
  hasValidTarget: boolean;
  ownWinRate: number | null;
  serverFinishDistribution: ReturnType<typeof calculateFinishDistribution>;
  comparisons: ReturnType<typeof compareBattleFeatures>;
  serverStatus: "loading" | "unavailable" | "ready";
  hasServerRecords: boolean;
}

export function BattlePredictionPanel({
  leftBey, rightBey, parts, targetPointsInput, setTargetPointsInput, hasValidTarget, ownWinRate,
  serverFinishDistribution, comparisons, serverStatus, hasServerRecords,
}: BattlePredictionPanelProps) {
  const serverFinishCount = serverFinishDistribution.reduce((sum, row) => sum + row.count, 0);
  const showServerCounts = serverStatus === "ready" || hasServerRecords;
  const serverCountLabel = serverStatus === "ready"
    ? `サーバー全${serverFinishCount}件`
    : hasServerRecords ? `取得済みの記録のみ ${serverFinishCount}件` : "サーバー件数未取得";
  return (
    <section className="data-panel battle-analysis__comparison" aria-labelledby="battle-prediction-title">
      <div className="battle-analysis__section-head">
        <h2 id="battle-prediction-title">Nポイント先取 勝率予測</h2>
        <label>先取ポイント
          <input
            type="number"
            min={1}
            max={MAX_TARGET_POINTS}
            value={targetPointsInput}
            onChange={(event) => setTargetPointsInput(event.target.value)}
          />
        </label>
      </div>
      {!hasValidTarget && <PublicFormError message={`先取ポイントは1～${MAX_TARGET_POINTS}の整数を指定してください。`} />}
      <div className="battle-analysis__prediction">
        <div><small>{SIDE_LABELS.left}の予測勝率</small><strong>{percentage(ownWinRate)}</strong></div>
        <div><small>{SIDE_LABELS.right}の予測勝率</small><strong>{percentage(ownWinRate === null ? null : 100 - ownWinRate)}</strong></div>
      </div>
      <p>各シュートが独立に同じ確率で起こると仮定し、決まり手の得点差を考慮して計算します。標本数が少ない場合は参考値です。</p>
      {serverStatus === "loading" && <p>サーバー記録を取得しています…</p>}
      {serverStatus === "unavailable" && (
        <p>サーバー記録を取得できませんでした。「登録データ一覧」から再読み込みできます。</p>
      )}
      <h3>同じカスタム同士のフィニッシュ内訳（{serverCountLabel}）</h3>
      {showServerCounts && <BattleFinishDistributionTable rows={serverFinishDistribution} percentLabel="割合" />}
      <h3>サーバー記録との比較（左ベイ視点）</h3>
      <div className="table-scroll">
        <table className="ranking-table">
          <thead><tr><th>比較条件（左右とも一致）</th><th>今回</th><th>サーバー</th><th>差</th><th>サーバー件数</th></tr></thead>
          <tbody>
            {comparisons.map((comparison) => (
              <tr key={comparison.type}>
                <th scope="row">{BEY_FEATURE_LABELS[comparison.type]}</th>
                <td>{percentage(comparison["local-win-rate"])}</td>
                <td>{percentage(comparison["server-win-rate"])}</td>
                <td>{signedDifference(comparison["difference-points"])}</td>
                <td>{showServerCounts ? comparison["sample-count"] : "未取得"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>サーバー集計は、この分析機能で送信された結果だけが対象です。双方の構成が比較分類で一致した記録を使用し、左右逆の投稿は補正します。</p>
      <small>現在の選択：{beyLabel(leftBey, parts) || "未選択"} 対 {beyLabel(rightBey, parts) || "未選択"} / 比較分類{ANALYSIS_FEATURE_TYPES.length}種</small>
    </section>
  );
}
