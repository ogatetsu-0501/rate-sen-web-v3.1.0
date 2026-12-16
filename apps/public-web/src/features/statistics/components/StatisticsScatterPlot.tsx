import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { StatisticsCustomEntry } from "@shared/types";
import { percent, signedPercent } from "../statisticsDisplayFormat";
import type { StatisticsScatterPlotProps } from "../types";

export function StatisticsScatterPlot({ entries }: StatisticsScatterPlotProps) {
  const plotted = entries.filter((entry) => entry["win-rate-delta"] !== null);
  const [selectedKey, setSelectedKey] = useState("");
  const pointIdPrefix = useId();
  const focusedPoint = useRef<SVGGElement | null>(null);
  const pointSelector = useRef<HTMLSelectElement | null>(null);
  const emptyMessage = useRef<HTMLParagraphElement | null>(null);

  useLayoutEffect(() => {
    const point = focusedPoint.current;
    if (!point || point.isConnected) return;
    focusedPoint.current = null;
    // 表示データの更新で点が消えても、すでに別の操作へ移ったフォーカスは奪わない。
    if (document.activeElement === document.body) {
      (pointSelector.current ?? emptyMessage.current)?.focus();
    }
  });

  // 描画座標の範囲と選択行を、得点のある点だけから一度に求めます。
  let maxAbsX = 5;
  let maxAbsY = 5;
  let selectedEntry: StatisticsCustomEntry | null = null;
  for (const entry of plotted) {
    maxAbsX = Math.max(maxAbsX, Math.abs(entry["adoption-delta"]));
    maxAbsY = Math.max(maxAbsY, Math.abs(entry["win-rate-delta"] ?? 0));
    if (selectedEntry === null && entry.key === selectedKey) selectedEntry = entry;
  }

  const hasSelectedEntry = selectedEntry !== null;
  useEffect(() => {
    if (selectedKey && !hasSelectedEntry) setSelectedKey("");
  }, [hasSelectedEntry, selectedKey]);

  if (!plotted.length) {
    return <p ref={emptyMessage} tabIndex={-1} className="statistics-empty">勝敗データのあるカスタムがありません。</p>;
  }

  const width = 760;
  const height = 420;
  const marginX = 82;
  const marginY = 62;
  const plotWidth = width - marginX * 2;
  const plotHeight = height - marginY * 2;
  const xLimit = Math.ceil(maxAbsX / 5) * 5;
  const yLimit = Math.ceil(maxAbsY / 5) * 5;
  const centerX = marginX + plotWidth / 2;
  const centerY = marginY + plotHeight / 2;
  const xOf = (value: number) => centerX + (value / xLimit) * (plotWidth / 2);
  const yOf = (value: number) => centerY - (value / yLimit) * (plotHeight / 2);

  function selectEntry(entryKey: string) {
    setSelectedKey(entryKey);
  }

  return (
    <div className="statistics-scatter-wrap">
      <svg className="statistics-scatter" viewBox={`0 0 ${width} ${height}`} role="group" aria-label="カスタム採用率と勝率の平均との差を示す散布図">
        <line className="statistics-scatter__axis" x1={marginX} y1={centerY} x2={width - marginX} y2={centerY} />
        <line className="statistics-scatter__axis" x1={centerX} y1={marginY} x2={centerX} y2={height - marginY} />
        <text className="statistics-scatter__axis-label" x={width - marginX} y={centerY - 10} textAnchor="end">人気 →</text>
        <text className="statistics-scatter__axis-label" x={marginX} y={centerY - 10}>← 不人気</text>
        <text className="statistics-scatter__axis-label" x={centerX + 10} y={marginY + 12}>勝率高</text>
        <text className="statistics-scatter__axis-label" x={centerX + 10} y={height - marginY - 6}>勝率低</text>
        <text className="statistics-scatter__zero" x={centerX + 8} y={centerY + 18}>0,0</text>
        {plotted.map((entry, index) => {
          const x = xOf(entry["adoption-delta"]);
          const y = yOf(entry["win-rate-delta"] ?? 0);
          const isSelected = entry.key === selectedKey;
          const descriptionId = `${pointIdPrefix}-point-${index}`;
          const summary = `採用率 ${percent(entry["adoption-rate"])} (${signedPercent(entry["adoption-delta"])})｜勝率 ${percent(entry["win-rate"])} (${signedPercent(entry["win-rate-delta"])})`;
          return (
            <g
              className={isSelected ? "statistics-scatter__point statistics-scatter__point--selected" : "statistics-scatter__point"}
              role="button"
              tabIndex={0}
              aria-label={`${entry.name}を選択`}
              aria-describedby={descriptionId}
              aria-pressed={isSelected}
              key={entry.key}
              onFocus={(event) => { focusedPoint.current = event.currentTarget; }}
              onBlur={(event) => {
                const point = event.currentTarget;
                if (focusedPoint.current !== point) return;
                if (event.relatedTarget) {
                  focusedPoint.current = null;
                  return;
                }
                // DOMから外す途中のblurと、先に利用者が操作を離れたblurを分けます。
                queueMicrotask(() => {
                  if (focusedPoint.current === point && point.isConnected && document.activeElement !== point) {
                    focusedPoint.current = null;
                  }
                });
              }}
              onClick={() => selectEntry(entry.key)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  selectEntry(entry.key);
                }
              }}
            >
              <desc id={descriptionId}>{summary}</desc>
              <circle className="statistics-scatter__dot" cx={x} cy={y} r={isSelected ? 10 : 7}>
                <title>{`${entry.name}｜${summary}`}</title>
              </circle>
            </g>
          );
        })}
      </svg>

      <div className="statistics-scatter__controls">
        <label>
          <span>ポイントのカスタム</span>
          <select ref={pointSelector} value={selectedKey} onChange={(event) => selectEntry(event.target.value)}>
            <option value="">選択してください</option>
            {plotted.map((entry) => (
              <option value={entry.key} key={entry.key}>{entry.name}</option>
            ))}
          </select>
        </label>
        <p>横軸：カスタム採用率 − 全カスタム平均 / 縦軸：カスタム勝率 − 対象カスタム全体勝率</p>
      </div>

      {selectedEntry && (
        <div className="statistics-scatter__selection" aria-live="polite">
          <strong>{selectedEntry.name}</strong>
          <dl>
            <div><dt>採用率</dt><dd>{percent(selectedEntry["adoption-rate"])}</dd></div>
            <div><dt>勝率</dt><dd>{percent(selectedEntry["win-rate"])}</dd></div>
            <div><dt>採用率平均との差</dt><dd>{signedPercent(selectedEntry["adoption-delta"])}</dd></div>
            <div><dt>勝率平均との差</dt><dd>{signedPercent(selectedEntry["win-rate-delta"])}</dd></div>
            <div><dt>勝敗</dt><dd>{selectedEntry.wins}-{selectedEntry.losses} / {selectedEntry["match-count"]}試合</dd></div>
          </dl>
        </div>
      )}
    </div>
  );
}
