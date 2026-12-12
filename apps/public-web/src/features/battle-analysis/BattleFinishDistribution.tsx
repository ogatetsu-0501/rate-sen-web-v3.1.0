import { formatPercentValue } from "@shared/numberDisplay";
import { FINISH_LABELS, type calculateFinishDistribution } from "./battleAnalysis";
import { SIDE_LABELS } from "./battleAnalysisDisplay";

type FinishDistribution = ReturnType<typeof calculateFinishDistribution>;

export function BattleFinishDistributionTable({ rows, percentLabel }: { rows: FinishDistribution; percentLabel: string }) {
  return (
      <div className="table-scroll">
        <table className="ranking-table">
          <thead><tr><th>勝った側</th><th>決まり手</th><th>件数</th><th>{percentLabel}</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.side + "-" + row.finish}>
                <th scope="row">{SIDE_LABELS[row.side]}</th>
                <td>{FINISH_LABELS[row.finish]}</td>
                <td>{row.count}件</td>
                <td>{formatPercentValue(row["percent-of-all"])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
  );
}

export function BattleLocalFinishDistribution({ eventCount, rows }: { eventCount: number; rows: FinishDistribution }) {
  return (
    <section className="data-panel battle-analysis__finish-distribution" aria-label="フィニッシュ内訳">
      <h2>フィニッシュ内訳（全{eventCount}件）</h2>
      <BattleFinishDistributionTable rows={rows} percentLabel="全体に占める割合" />
      <small>左右それぞれの4種類の決まり手を、全シュートを分母として表示します。</small>
    </section>
  );
}
