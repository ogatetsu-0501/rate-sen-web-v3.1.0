import { memo, useMemo, useState } from "react";
import type { StatisticsMetricEntry, StatisticsPartSection } from "@shared/types";
import { percent } from "../statisticsDisplayFormat";

type MetricSortKey = "adoption-rate" | "win-rate";
const PART_PREVIEW_LIMIT = 10;

function metricValue(row: StatisticsMetricEntry, sortKey: MetricSortKey): number {
  if (sortKey === "win-rate") {
    return row["win-rate"] ?? -1;
  }
  return row["adoption-rate"];
}

function sortMetricRows(rows: StatisticsMetricEntry[], sortKey: MetricSortKey): StatisticsMetricEntry[] {
  const secondaryKey: MetricSortKey = sortKey === "adoption-rate" ? "win-rate" : "adoption-rate";
  return [...rows].sort((left, right) => {
    return metricValue(right, sortKey) - metricValue(left, sortKey)
      || metricValue(right, secondaryKey) - metricValue(left, secondaryKey)
      || left.name.localeCompare(right.name, "ja");
  });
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

function SortableMetricHeader({
  label,
  sortKey,
  activeSortKey,
  onSort,
}: {
  label: string;
  sortKey: MetricSortKey;
  activeSortKey: MetricSortKey;
  onSort: (sortKey: MetricSortKey) => void;
}) {
  const isActive = sortKey === activeSortKey;
  return (
    <th aria-sort={isActive ? "descending" : "none"}>
      <button
        className={isActive ? "statistics-table-sort statistics-table-sort--active" : "statistics-table-sort"}
        type="button"
        onClick={() => onSort(sortKey)}
      >
        <span>{label}</span>
        <span aria-hidden="true">{isActive ? "↓" : "↕"}</span>
      </button>
    </th>
  );
}

function PartSectionTable({ section }: { section: StatisticsPartSection }) {
  const [sortKey, setSortKey] = useState<MetricSortKey>("adoption-rate");
  const [isRowsExpanded, setIsRowsExpanded] = useState(false);
  const [isSubRowsExpanded, setIsSubRowsExpanded] = useState(false);
  const sortedRows = useMemo(() => sortMetricRows(section.rows, sortKey), [section.rows, sortKey]);
  const sortedSubRows = useMemo(
    () => sortMetricRows(section["sub-rows"] ?? [], sortKey),
    [section, sortKey],
  );
  const visibleRows = isRowsExpanded ? sortedRows : sortedRows.slice(0, PART_PREVIEW_LIMIT);
  const visibleSubRows = isSubRowsExpanded ? sortedSubRows : sortedSubRows.slice(0, PART_PREVIEW_LIMIT);
  const hiddenRowCount = sortedRows.length - visibleRows.length;
  const hiddenSubRowCount = sortedSubRows.length - visibleSubRows.length;
  const hasUsageShare = (row: StatisticsMetricEntry) => row["usage-share"] !== undefined;
  const showUsage = section.rows.some(hasUsageShare)
    || section["sub-rows"]?.some(hasUsageShare) === true;
  const columnCount = showUsage ? 5 : 4;

  return (
    <div className="statistics-table-wrap">
      <table className={`statistics-table statistics-table--${columnCount}-columns`}>
        <thead>
          <tr>
            <th>パーツ</th>
            <SortableMetricHeader
              label="採用率"
              sortKey="adoption-rate"
              activeSortKey={sortKey}
              onSort={setSortKey}
            />
            {showUsage && <th>使用シェア</th>}
            <SortableMetricHeader
              label="勝率"
              sortKey="win-rate"
              activeSortKey={sortKey}
              onSort={setSortKey}
            />
            <th>勝敗</th>
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((row) => <MetricRow row={row} showUsage={showUsage} key={row.key} />)}
          {!!hiddenRowCount && (
            <tr className="statistics-table__more-row">
              <td colSpan={columnCount}>
                <button type="button" onClick={() => setIsRowsExpanded(true)}>
                  残り{hiddenRowCount}件を表示
                </button>
              </td>
            </tr>
          )}
          {isRowsExpanded && sortedRows.length > PART_PREVIEW_LIMIT && (
            <tr className="statistics-table__more-row">
              <td colSpan={columnCount}>
                <button type="button" onClick={() => setIsRowsExpanded(false)}>上位10件に戻す</button>
              </td>
            </tr>
          )}
          {!!sortedSubRows.length && (
            <tr className="statistics-table__sub-heading"><th colSpan={columnCount}>プラロックチップ内訳</th></tr>
          )}
          {visibleSubRows.map((row) => <MetricRow row={row} isSubRow showUsage={showUsage} key={row.key} />)}
          {!!hiddenSubRowCount && (
            <tr className="statistics-table__more-row">
              <td colSpan={columnCount}>
                <button type="button" onClick={() => setIsSubRowsExpanded(true)}>
                  プラロックチップ内訳の残り{hiddenSubRowCount}件を表示
                </button>
              </td>
            </tr>
          )}
          {isSubRowsExpanded && sortedSubRows.length > PART_PREVIEW_LIMIT && (
            <tr className="statistics-table__more-row">
              <td colSpan={columnCount}>
                <button type="button" onClick={() => setIsSubRowsExpanded(false)}>内訳を上位10件に戻す</button>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export const StatisticsPartCard = memo(function StatisticsPartCard({ label, sections }: { label: string; sections: StatisticsPartSection[] }) {
  return (
    <article className="statistics-card" key={label}>
      <header>
        <div><small>PART TYPE</small><h3>{label}</h3></div>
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
          <PartSectionTable section={section} />
        </div>
      ))}
    </article>
  );
});
