import { memo, useMemo, useState } from "react";
import type {
  PublicStatisticsPeriod,
  StatisticsCustomType,
  StatisticsPartSection,
} from "@shared/types";
import type { StatisticsViewProps } from "./types";
import { AuthenticatedStatisticsDashboard } from "./components/AuthenticatedStatisticsDashboard";
import { PublicStatisticsDashboard } from "./components/PublicStatisticsDashboard";
import { StatisticsPartCard } from "./components/StatisticsPartCard";
import { StatisticsCustomCards } from "./components/StatisticsCustomCards";
import { percent } from "./statisticsDisplayFormat";
import "./statistics.css";

const PUBLIC_SCOPES = ["tournament", "month", "cumulative"] as const;
type PublicScope = (typeof PUBLIC_SCOPES)[number];
const PUBLIC_SCOPE_LABELS = { tournament: "大会別", month: "月別", cumulative: "累計" } satisfies Record<PublicScope, string>;
const CUSTOM_TYPES: StatisticsCustomType[] = [
  "blade-bit",
  "blade-ratchet",
  "blade-ratchet-bit",
];

function periodOptions(scope: PublicScope, statistics: StatisticsViewProps["statistics"]): PublicStatisticsPeriod[] {
  if (scope === "tournament") {
    return statistics.tournaments;
  }
  if (scope === "month") {
    return statistics.months;
  }
  return statistics.cumulative ? [statistics.cumulative] : [];
}

export const StatisticsView = memo(function StatisticsView({ statistics, viewer }: StatisticsViewProps) {
  const [preferredScope, setScope] = useState<PublicScope>("tournament");
  const scope = periodOptions(preferredScope, statistics).length
    ? preferredScope
    : (PUBLIC_SCOPES.find((candidate) => !!periodOptions(candidate, statistics).length) ?? preferredScope);
  const [selectedPeriodKey, setSelectedPeriodKey] = useState("");
  const [customType, setCustomType] = useState<StatisticsCustomType>("blade-bit");
  const options = useMemo(() => periodOptions(scope, statistics), [scope, statistics]);

  const period = options.find((candidate) => candidate["scope-key"] === selectedPeriodKey)
    ?? options.at(0)
    ?? null;
  const resolvedPeriodKey = period?.["scope-key"] ?? "";
  if (selectedPeriodKey !== resolvedPeriodKey) {
    // 表示前に選択を確定し、消えた期間が復活しても勝手に戻らないようにする。
    setSelectedPeriodKey(resolvedPeriodKey);
  }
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
        <div className="statistics-scope-tabs" role="group" aria-label="集計期間">
          {PUBLIC_SCOPES.map((candidate) => (
            <button
              className={scope === candidate ? "active" : ""}
              type="button"

              aria-pressed={scope === candidate}
              key={candidate}
              disabled={!periodOptions(candidate, statistics).length}
              onClick={() => setScope(candidate)}
            >
              {PUBLIC_SCOPE_LABELS[candidate]}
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

      <PublicStatisticsDashboard period={period} customGroup={customGroup} />

      <div className="statistics-section-heading">
        <div><small>01 / PARTS</small><h2>パーツ採用率・勝率</h2></div>
      </div>

      <div className="statistics-parts-grid">
        {partCards.map((card) => <StatisticsPartCard label={card.label} sections={card.sections} key={card.key} />)}
      </div>

      <div className="statistics-section-heading">
        <div><small>02 / CUSTOM</small><h2>カスタム採用率・勝率</h2></div>
        <p>採用率上位を勝率と共に表示します。</p>
      </div>

      <div className="statistics-custom-tabs" role="group" aria-label="カスタム集計種類">
        {CUSTOM_TYPES.map((type) => {
          const group = period.customs.find((candidate) => candidate.type === type);
          return (
            <button
              className={customType === type ? "active" : ""}
              type="button"

              aria-pressed={customType === type}
              key={type}
              onClick={() => setCustomType(type)}
            >{group?.label ?? type}</button>
          );
        })}
      </div>

      {customGroup && <StatisticsCustomCards customGroup={customGroup} />}

      {viewer && (
        <AuthenticatedStatisticsDashboard
          user={viewer.user}
          parts={viewer.parts}
          ranking={viewer.ranking}
          tournaments={viewer.tournaments}
          revision={viewer.revision}
          playerNames={viewer.playerNames}
        />
      )}
    </section>
  );
});
