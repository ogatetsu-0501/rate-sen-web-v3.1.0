import { useEffect, useMemo, useState } from "react";
import type {
  PublicStatisticsPeriod,
  StatisticsCustomEntry,
  StatisticsCustomType,
  StatisticsMetricEntry,
  StatisticsPartSection,
} from "@shared/types";
import type { StatisticsViewProps } from "./types";

type PublicScope = "tournament" | "month" | "cumulative";

const CUSTOM_TYPES: StatisticsCustomType[] = [
  "blade-bit",
  "blade-ratchet",
  "blade-ratchet-bit",
];

function percent(value: number | null): string {
  return value === null ? "—" : `${value.toFixed(1)}%`;
}

function signedPercent(value: number | null): string {
  if (value === null) {
    return "—";
  }
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}pt`;
}

function MetricRow({
  row,
  isSubRow = false,
  showUsage = false,
}: {
  row: StatisticsMetricEntry;
  isSubRow?: boolean;
  showUsage?: boolean;
}) {
  return (
    <tr className={isSubRow ? "statistics-table__sub-row" : undefined}>
      <th scope="row">
        <strong>{row.name}</strong>
        <small>{row["adoption-count"]}/{row["adoption-denominator"]}</small>
      </th>
      <td><strong>{percent(row["adoption-rate"])}</strong></td>
      {showUsage && (
        <td>
          {row["usage-share"] === undefined
            ? "—"
            : <><strong>{percent(row["usage-share"])}</strong><small>{row["usage-label"]}</small></>}
        </td>
      )}
      <td><strong>{percent(row["win-rate"])}</strong></td>
      <td>{row.wins}-{row.losses}<small>{row["match-count"]}試合</small></td>
    </tr>
  );
}

function PartCard({ label, sections }: { label: string; sections: StatisticsPartSection[] }) {
  return (
    <article className="statistics-card" key={label}>
      <header>
        <div><small>PART TYPE</small><h3>{label}</h3></div>
        <span>パーツ種類の並び順設定に従って表示</span>
      </header>
      {sections.map((section) => (
        <div className="statistics-part-block" key={section.key}>
          {(sections.length > 1 || section.key === "assist-blade" || section.key === "over-blade") && (
            <div className="statistics-part-block__heading">
              <strong>{section.key === "blade" ? "ブレード本体" : section.label}</strong>
              <span>{section["denominator-label"]}</span>
            </div>
          )}
          {sections.length === 1 && (
            <p className="statistics-part-block__note">{section["denominator-label"]}</p>
          )}
          {(() => {
            const showUsage = [...section.rows, ...(section["sub-rows"] ?? [])]
              .some((row) => row["usage-share"] !== undefined);
            return (
              <div className="statistics-table-wrap">
                <table className="statistics-table">
                  <thead><tr><th>パーツ</th><th>採用率</th>{showUsage && <th>使用シェア</th>}<th>勝率</th><th>勝敗</th></tr></thead>
                  <tbody>
                    {section.rows.map((row) => <MetricRow row={row} showUsage={showUsage} key={row.key} />)}
                    {!!section["sub-rows"]?.length && (
                      <tr className="statistics-table__sub-heading"><th colSpan={showUsage ? 5 : 4}>プラロックチップ内訳</th></tr>
                    )}
                    {section["sub-rows"]?.map((row) => <MetricRow row={row} isSubRow showUsage={showUsage} key={row.key} />)}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </div>
      ))}
    </article>
  );
}

function ScatterPlot({ entries }: { entries: StatisticsCustomEntry[] }) {
  const plotted = entries.filter((entry) => entry["win-rate-delta"] !== null);
  if (!plotted.length) {
    return <p className="statistics-empty">勝敗データのあるカスタムがありません。</p>;
  }

  const width = 760;
  const height = 420;
  const marginX = 82;
  const marginY = 62;
  const plotWidth = width - marginX * 2;
  const plotHeight = height - marginY * 2;
  const maxAbsX = Math.max(5, ...plotted.map((entry) => Math.abs(entry["adoption-delta"])));
  const maxAbsY = Math.max(5, ...plotted.map((entry) => Math.abs(entry["win-rate-delta"] ?? 0)));
  const xLimit = Math.ceil(maxAbsX / 5) * 5;
  const yLimit = Math.ceil(maxAbsY / 5) * 5;
  const centerX = marginX + plotWidth / 2;
  const centerY = marginY + plotHeight / 2;
  const xOf = (value: number) => centerX + (value / xLimit) * (plotWidth / 2);
  const yOf = (value: number) => centerY - (value / yLimit) * (plotHeight / 2);
  const labels = new Set(plotted.slice(0, 8).map((entry) => entry.key));

  return (
    <div className="statistics-scatter-wrap">
      <svg className="statistics-scatter" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="カスタム採用率と勝率の平均との差を示す散布図">
        <line className="statistics-scatter__axis" x1={marginX} y1={centerY} x2={width - marginX} y2={centerY} />
        <line className="statistics-scatter__axis" x1={centerX} y1={marginY} x2={centerX} y2={height - marginY} />
        <text className="statistics-scatter__axis-label" x={width - marginX} y={centerY - 10} textAnchor="end">人気 →</text>
        <text className="statistics-scatter__axis-label" x={marginX} y={centerY - 10}>← 不人気</text>
        <text className="statistics-scatter__axis-label" x={centerX + 10} y={marginY + 12}>勝率高</text>
        <text className="statistics-scatter__axis-label" x={centerX + 10} y={height - marginY - 6}>勝率低</text>
        <text className="statistics-scatter__zero" x={centerX + 8} y={centerY + 18}>0,0</text>
        {plotted.map((entry) => {
          const x = xOf(entry["adoption-delta"]);
          const y = yOf(entry["win-rate-delta"] ?? 0);
          return (
            <g key={entry.key}>
              <circle className="statistics-scatter__dot" cx={x} cy={y} r="7">
                <title>{`${entry.name}｜採用率 ${percent(entry["adoption-rate"])} (${signedPercent(entry["adoption-delta"])})｜勝率 ${percent(entry["win-rate"])} (${signedPercent(entry["win-rate-delta"])})`}</title>
              </circle>
              {labels.has(entry.key) && (
                <text className="statistics-scatter__point-label" x={x + 10} y={y - 9}>{entry.name}</text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="statistics-scatter__legend">
        <span>横軸：カスタム採用率 − 全カスタム平均</span>
        <span>縦軸：カスタム勝率 − 対象カスタム全体勝率</span>
      </div>
    </div>
  );
}

function periodOptions(scope: PublicScope, statistics: StatisticsViewProps["statistics"]): PublicStatisticsPeriod[] {
  if (scope === "tournament") {
    return statistics.tournaments;
  }
  if (scope === "month") {
    return statistics.months;
  }
  return statistics.cumulative ? [statistics.cumulative] : [];
}

/** 管理者が生成した集計済みJSONだけを表示し、暗号化された生の大会データは読みません。 */
export function StatisticsView({ statistics }: StatisticsViewProps) {
  const [scope, setScope] = useState<PublicScope>("tournament");
  const [selectedPeriodKey, setSelectedPeriodKey] = useState("");
  const [customType, setCustomType] = useState<StatisticsCustomType>("blade-bit");
  const options = useMemo(() => periodOptions(scope, statistics), [scope, statistics]);

  useEffect(() => {
    if (!options.some((period) => period["scope-key"] === selectedPeriodKey)) {
      setSelectedPeriodKey(options.at(0)?.["scope-key"] ?? "");
    }
  }, [options, selectedPeriodKey]);

  const period = options.find((candidate) => candidate["scope-key"] === selectedPeriodKey)
    ?? options.at(0)
    ?? null;
  const customGroup = period?.customs.find((group) => group.type === customType) ?? null;
  const partCards = useMemo(() => {
    if (!period) {
      return [];
    }
    const byKey = new Map(period.parts.map((section) => [section.key, section]));
    const cardDefinitions = [
      { key: "lock-chip", label: "ロックチップ", sectionKeys: ["lock-chip"] },
      { key: "blade", label: "ブレード", sectionKeys: ["blade", "assist-blade", "over-blade"] },
      { key: "ratchet", label: "ラチェット", sectionKeys: ["ratchet"] },
      { key: "bit", label: "ビット", sectionKeys: ["bit"] },
    ] as const;
    return cardDefinitions
      .map((definition) => {
        const sections = definition.sectionKeys
          .map((key) => byKey.get(key))
          .filter((section): section is StatisticsPartSection => !!section)
          .sort((left, right) => left["sort-order"] - right["sort-order"]);
        return {
          ...definition,
          sections,
          sortOrder: Math.min(...sections.map((section) => section["sort-order"])),
        };
      })
      .filter((card) => !!card.sections.length)
      .sort((left, right) => left.sortOrder - right.sortOrder);
  }, [period]);

  if (!statistics["generated-at"] || !period) {
    return (
      <section className="page-section statistics-page">
        <div className="page-heading">
          <p>STATISTICS</p>
          <h1>統計</h1>
        </div>
        <div className="data-panel statistics-empty-panel">
          <h2>統計データはまだ公開されていません。</h2>
          <p>大会の採用ベイ登録後、管理者が統計データを生成・公開すると表示されます。</p>
        </div>
      </section>
    );
  }

  return (
    <section className="page-section statistics-page">
      <div className="page-heading statistics-heading">
        <div>
          <p>STATISTICS</p>
          <h1>統計</h1>
        </div>
        <span>GENERATED {statistics["generated-at"]}</span>
      </div>

      <div className="statistics-scope-panel">
        <div className="statistics-scope-tabs" role="tablist" aria-label="集計期間">
          {(["tournament", "month", "cumulative"] as const).map((candidate) => (
            <button
              className={scope === candidate ? "active" : ""}
              type="button"
              role="tab"
              aria-selected={scope === candidate}
              key={candidate}
              onClick={() => setScope(candidate)}
            >
              {candidate === "tournament" ? "大会別" : candidate === "month" ? "月別" : "累計"}
            </button>
          ))}
        </div>
        {scope !== "cumulative" && (
          <label className="statistics-period-select">
            <span>{scope === "tournament" ? "大会" : "月"}</span>
            <select value={period["scope-key"]} onChange={(event) => setSelectedPeriodKey(event.target.value)}>
              {options.map((option) => <option key={option["scope-key"]} value={option["scope-key"]}>{option.label}</option>)}
            </select>
          </label>
        )}
      </div>

      <div className="statistics-summary-grid">
        <article><small>対象</small><strong>{period.label}</strong></article>
        <article><small>ベイ登録済み参加枠</small><strong>{period["registered-entry-count"]}/{period["participant-entry-count"]}</strong><span>{percent(period["coverage-rate"])}</span></article>
        <article><small>集計ベイ</small><strong>{period["registered-bey-count"]}</strong><span>3ベイ単位</span></article>
        <article><small>対戦</small><strong>{period["match-count"]}</strong><span>勝敗確定試合</span></article>
      </div>

      <div className="statistics-section-heading">
        <div><small>01 / PARTS</small><h2>パーツ採用率・勝率</h2></div>
        <p>通常パーツは参加枠に対する採用率。プラロックチップだけ採用率と使用シェアを併記します。</p>
      </div>

      <div className="statistics-parts-grid">
        {partCards.map((card) => <PartCard label={card.label} sections={card.sections} key={card.key} />)}
      </div>

      <div className="statistics-section-heading">
        <div><small>02 / CUSTOM</small><h2>カスタム採用率・勝率</h2></div>
        <p>期間ごとに管理者が設定した件数まで採用率上位を表示します。散布図は勝敗データのある全カスタムが対象です。</p>
      </div>

      <div className="statistics-custom-tabs" role="tablist" aria-label="カスタム集計種類">
        {CUSTOM_TYPES.map((type) => {
          const group = period.customs.find((candidate) => candidate.type === type);
          return (
            <button
              className={customType === type ? "active" : ""}
              type="button"
              role="tab"
              aria-selected={customType === type}
              key={type}
              onClick={() => setCustomType(type)}
            >{group?.label ?? type}</button>
          );
        })}
      </div>

      {customGroup && (
        <div className="statistics-custom-layout">
          <article className="statistics-card statistics-ranking-card">
            <header>
              <div><small>ADOPTION RANKING</small><h3>{customGroup.label}</h3></div>
              <span>上位 {customGroup["top-limit"]}件</span>
            </header>
            <ol className="statistics-custom-ranking">
              {customGroup.ranking.map((entry, index) => (
                <li key={entry.key}>
                  <span className="statistics-custom-rank">{String(index + 1).padStart(2, "0")}</span>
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
            <ScatterPlot entries={customGroup.scatter} />
          </article>
        </div>
      )}
    </section>
  );
}
