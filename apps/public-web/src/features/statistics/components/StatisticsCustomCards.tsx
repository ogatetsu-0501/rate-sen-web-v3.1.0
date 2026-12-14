import type { StatisticsCustomEntry } from "@shared/types";
import { percent } from "../statisticsDisplayFormat";
import { StatisticsScatterPlot } from "./StatisticsScatterPlot";
import type { StatisticsCustomCardsProps } from "../types";

function sameCustomRank(left: StatisticsCustomEntry, right: StatisticsCustomEntry): boolean {
  return left["adoption-rate"] === right["adoption-rate"]
    && left["win-rate"] === right["win-rate"];
}

function customRank(entries: StatisticsCustomEntry[], index: number): number {
  let firstIndex = index;
  while (firstIndex > 0 && sameCustomRank(entries[firstIndex - 1], entries[index])) {
    firstIndex -= 1;
  }
  return firstIndex + 1;
}

export function StatisticsCustomCards({ customGroup }: StatisticsCustomCardsProps) {
  return (
    <div className="statistics-custom-layout">
      <article className="statistics-card statistics-ranking-card">
        <header>
          <div><small>ADOPTION RANKING</small><h3>{customGroup.label}</h3></div>
          <span>上位 {customGroup["top-limit"]}件 </span>
        </header>
        <ol className="statistics-custom-ranking">
          {customGroup.ranking.map((entry, index) => (
            <li key={entry.key}>
              <span className="statistics-custom-rank">{String(customRank(customGroup.ranking, index)).padStart(2, "0")}</span>
              <div><strong>{entry.name}</strong><small>{entry.wins}-{entry.losses} / {entry["match-count"]}試合</small></div>
              <dl><div><dt>採用率</dt><dd>{percent(entry["adoption-rate"])}</dd></div><div><dt>勝率</dt><dd>{percent(entry["win-rate"])}</dd></div></dl>
            </li>
          ))}
          {!customGroup.ranking.length && <li className="statistics-empty">対象カスタムがありません。</li>}
        </ol>
      </article>

      <article className="statistics-card statistics-scatter-card">
        <header>
          <div><small>ADOPTION × WIN RATE</small><h3>採用率と勝率</h3></div>
          <span>中心 = 平均 0,0</span>
        </header>
        <StatisticsScatterPlot entries={customGroup.scatter} />
      </article>
    </div>
  );
}
