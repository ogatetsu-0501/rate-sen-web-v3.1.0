import { useId, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { PAGE_LABELS } from "@public/constants";
import { moveHorizontalTab } from "@public/components/horizontalTabs";
import "./league-guide.css";

const BRACKET_KINDS = ["4", "8", "12"] as const;
type BracketKind = typeof BRACKET_KINDS[number];

interface FormatRow {
  participantCount: number;
  leagueLabel: "1リーグ" | "2リーグ" | "3リーグ";
  split: string;
  advance: string;
  bracket: string;
}

interface EntryLayout {
  id: string;
  label: string;
  side: "left" | "right";
  x: number;
  y: number;
}

interface ScoreLayout {
  id: string;
  x: number;
  y: number;
}

interface LineLayout {
  id: string;
  points: Array<[number, number]>;
}

interface BracketLayout {
  title: string;
  entries: EntryLayout[];
  scores: ScoreLayout[];
  lines: LineLayout[];
  printSeedLabels: boolean;
  crownY: number;
  description: string;
}

const CANVAS_WIDTH = 1414;
const CANVAS_HEIGHT = 1000;
const ENTRY_WIDTH = 315;
const ENTRY_HEIGHT = 50;
const SCORE_SIZE = 50;

function formatRows(): FormatRow[] {
  const rows: FormatRow[] = [];
  for (let participantCount = 2; participantCount <= 24; participantCount += 1) {
    if (participantCount <= 4) {
      rows.push({
        participantCount,
        leagueLabel: "1リーグ",
        split: `A${participantCount}人`,
        advance: "決勝なし",
        bracket: "総当たりのみ",
      });
      continue;
    }
    if (participantCount <= 8) {
      rows.push({
        participantCount,
        leagueLabel: "1リーグ",
        split: `A${participantCount}人`,
        advance: "A上位4人",
        bracket: "4人トーナメント表",
      });
      continue;
    }
    if (participantCount <= 11) {
      const a = Math.ceil(participantCount / 2);
      const b = Math.floor(participantCount / 2);
      rows.push({
        participantCount,
        leagueLabel: "2リーグ",
        split: `A${a}人 / B${b}人`,
        advance: "A上位5人 + B上位3人",
        bracket: "8人トーナメント表",
      });
      continue;
    }

    const a = Math.ceil(participantCount / 3);
    const b = Math.ceil((participantCount - a) / 2);
    const c = participantCount - a - b;
    let aAdvance = 6;
    if (participantCount === 12) aAdvance = 4;
    else if (participantCount <= 15) aAdvance = 5;
    rows.push({
      participantCount,
      leagueLabel: "3リーグ",
      split: `A${a}人 / B${b}人 / C${c}人`,
      advance: `A上位${aAdvance}人 + B上位3人 + C上位3人`,
      bracket: "12人トーナメント表",
    });
  }
  return rows;
}

const FORMAT_ROWS = formatRows();

const BRACKETS: Record<BracketKind, BracketLayout> = {
  "4": {
    title: "4人トーナメント表",
    printSeedLabels: true,
    crownY: 300,
    description: "",
    entries: [
      { id: "left-a1", label: "A1", side: "left", x: 79, y: 286 },
      { id: "right-a3", label: "A3", side: "right", x: 1020, y: 286 },
      { id: "left-a4", label: "A4", side: "left", x: 79, y: 664 },
      { id: "right-a2", label: "A2", side: "right", x: 1020, y: 664 },
    ],
    scores: [
      { id: "l-semi-top", x: 399.954, y: 248 },
      { id: "r-semi-top", x: 964.046, y: 248 },
      { id: "l-semi-bottom", x: 399.954, y: 702 },
      { id: "r-semi-bottom", x: 964.046, y: 702 },
      { id: "final-left", x: 642.974, y: 516 },
      { id: "final-right", x: 721.026, y: 516 },
      { id: "third-left", x: 635.055, y: 870 },
      { id: "third-right", x: 728.945, y: 870 },
    ],
    lines: [
      { id: "semi-left-top", points: [[400, 312], [550, 312], [550, 500]] },
      { id: "semi-right-top", points: [[1014, 312], [864, 312], [864, 500]] },
      { id: "semi-left-bottom", points: [[400, 688], [550, 688], [550, 500]] },
      { id: "semi-right-bottom", points: [[1014, 688], [864, 688], [864, 500]] },
      { id: "final", points: [[555, 580], [855, 580]] },
      { id: "crown-stem", points: [[707, 400], [707, 580]] },
      { id: "third", points: [[611, 935], [803, 935]] },
      { id: "third-stem", points: [[707, 850], [707, 935]] },
    ],
  },
  "8": {
    title: "8人トーナメント表",
    printSeedLabels: false,
    crownY: 310,
    description: "",
    entries: [
      { id: "l-top-outer", label: "A1", side: "left", x: 25, y: 200 },
      { id: "l-top-inner", label: "B3", side: "left", x: 25, y: 369 },
      { id: "l-bottom-outer", label: "A4", side: "left", x: 25, y: 750 },
      { id: "l-bottom-inner", label: "A5", side: "left", x: 25, y: 581 },
      { id: "r-top-outer", label: "A3", side: "right", x: 1074, y: 200 },
      { id: "r-top-inner", label: "B1", side: "right", x: 1074, y: 369 },
      { id: "r-bottom-outer", label: "A2", side: "right", x: 1074, y: 750 },
      { id: "r-bottom-inner", label: "B2", side: "right", x: 1074, y: 581 },
    ],
    scores: [
      { id: "l-qf-root-top", x: 346.024, y: 408 },
      { id: "r-qf-root-top", x: 1017.976, y: 408 },
      { id: "l-qf-root-bottom", x: 346.024, y: 542 },
      { id: "r-qf-root-bottom", x: 1017.976, y: 542 },
      { id: "l-qf-win-top", x: 346, y: 166 },
      { id: "r-qf-win-top", x: 1018, y: 166 },
      { id: "l-qf-win-bottom", x: 346, y: 784 },
      { id: "r-qf-win-bottom", x: 1018, y: 784 },
      { id: "l-semi-top", x: 494, y: 248 },
      { id: "r-semi-top", x: 870, y: 248 },
      { id: "l-semi-bottom", x: 494, y: 702 },
      { id: "r-semi-bottom", x: 870, y: 702 },
      { id: "final-left", x: 642.974, y: 486 },
      { id: "final-right", x: 721.026, y: 486 },
      { id: "third-left", x: 643.055, y: 871 },
      { id: "third-right", x: 720.945, y: 871 },
    ],
    lines: [
      { id: "qf-l-top", points: [[340, 225], [480, 225], [480, 394], [340, 394]] },
      { id: "qf-r-top", points: [[1074, 225], [934, 225], [934, 394], [1074, 394]] },
      { id: "qf-l-bottom", points: [[340, 775], [480, 775], [480, 606], [340, 606]] },
      { id: "qf-r-bottom", points: [[1074, 775], [934, 775], [934, 606], [1074, 606]] },
      { id: "semi-l-top", points: [[480, 312], [610, 312], [610, 500]] },
      { id: "semi-r-top", points: [[934, 312], [804, 312], [804, 500]] },
      { id: "semi-l-bottom", points: [[480, 688], [610, 688], [610, 500]] },
      { id: "semi-r-bottom", points: [[934, 688], [804, 688], [804, 500]] },
      { id: "final", points: [[610, 550], [804, 550]] },
      { id: "crown-stem", points: [[707, 400], [707, 550]] },
      { id: "third", points: [[611, 935], [803, 935]] },
      { id: "third-stem", points: [[707, 850], [707, 935]] },
    ],
  },
  "12": {
    title: "12人トーナメント表",
    printSeedLabels: true,
    crownY: 310,
    description: "12〜15人では不足枠をBYE（不戦勝）として使います。",
    entries: [
      { id: "l-b3", label: "B3", side: "left", x: 25, y: 159 },
      { id: "l-c3", label: "C3", side: "left", x: 25, y: 249 },
      { id: "l-a1", label: "A1", side: "left", x: 25, y: 369 },
      { id: "l-a4", label: "A4", side: "left", x: 25, y: 581 },
      { id: "l-b1", label: "B1", side: "left", x: 25, y: 701 },
      { id: "l-a6", label: "A6", side: "left", x: 25, y: 791 },
      { id: "r-a5", label: "A5", side: "right", x: 1074, y: 159 },
      { id: "r-c1", label: "C1", side: "right", x: 1074, y: 249 },
      { id: "r-a3", label: "A3", side: "right", x: 1074, y: 369 },
      { id: "r-a2", label: "A2", side: "right", x: 1074, y: 581 },
      { id: "r-c2", label: "C2", side: "right", x: 1074, y: 701 },
      { id: "r-b2", label: "B2", side: "right", x: 1074, y: 791 },
    ],
    scores: [
      { id: "l-r1-top-a", x: 346.034, y: 120 },
      { id: "r-r1-top-a", x: 1017.966, y: 120 },
      { id: "l-r1-bottom-b", x: 346.034, y: 830 },
      { id: "r-r1-bottom-b", x: 1017.966, y: 830 },
      { id: "l-r1-top-b", x: 346.034, y: 288 },
      { id: "r-r1-top-b", x: 1017.966, y: 288 },
      { id: "l-r1-bottom-a", x: 346.034, y: 662 },
      { id: "r-r1-bottom-a", x: 1017.966, y: 662 },
      { id: "l-r2-top", x: 444.024, y: 408 },
      { id: "r-r2-top", x: 919.976, y: 408 },
      { id: "l-r2-bottom", x: 444.024, y: 542 },
      { id: "r-r2-bottom", x: 919.976, y: 542 },
      { id: "l-r2-win-top", x: 444.024, y: 165 },
      { id: "r-r2-win-top", x: 919.976, y: 165 },
      { id: "l-r2-win-bottom", x: 444.024, y: 785 },
      { id: "r-r2-win-bottom", x: 919.976, y: 785 },
      { id: "l-semi-top", x: 533.954, y: 248 },
      { id: "r-semi-top", x: 830.046, y: 248 },
      { id: "l-semi-bottom", x: 533.954, y: 702 },
      { id: "r-semi-bottom", x: 830.046, y: 702 },
      { id: "final-left", x: 642.974, y: 486 },
      { id: "final-right", x: 721.026, y: 486 },
      { id: "third-left", x: 643.055, y: 871 },
      { id: "third-right", x: 720.945, y: 871 },
    ],
    lines: [
      { id: "r1-l-top", points: [[340, 184], [430, 184], [430, 274], [340, 274]] },
      { id: "r1-r-top", points: [[1074, 184], [984, 184], [984, 274], [1074, 274]] },
      { id: "r1-l-bottom", points: [[340, 816], [430, 816], [430, 726], [340, 726]] },
      { id: "r1-r-bottom", points: [[1074, 816], [984, 816], [984, 726], [1074, 726]] },
      { id: "r2-l-top", points: [[430, 229], [520, 229], [520, 394], [340, 394]] },
      { id: "r2-r-top", points: [[984, 229], [894, 229], [894, 394], [1074, 394]] },
      { id: "r2-l-bottom", points: [[430, 771], [520, 771], [520, 606], [340, 606]] },
      { id: "r2-r-bottom", points: [[984, 771], [894, 771], [894, 606], [1074, 606]] },
      { id: "semi-l-top", points: [[520, 312], [610, 312], [610, 500]] },
      { id: "semi-r-top", points: [[894, 312], [804, 312], [804, 500]] },
      { id: "semi-l-bottom", points: [[520, 688], [610, 688], [610, 500]] },
      { id: "semi-r-bottom", points: [[894, 688], [804, 688], [804, 500]] },
      { id: "final", points: [[610, 550], [804, 550]] },
      { id: "crown-stem", points: [[707, 400], [707, 550]] },
      { id: "third", points: [[611, 935], [803, 935]] },
      { id: "third-stem", points: [[707, 850], [707, 935]] },
    ],
  },
};

function absoluteStyle(x: number, y: number, width: number, height: number): CSSProperties {
  return {
    left: `${(x / CANVAS_WIDTH) * 100}%`,
    top: `${(y / CANVAS_HEIGHT) * 100}%`,
    width: `${(width / CANVAS_WIDTH) * 100}%`,
    height: `${(height / CANVAS_HEIGHT) * 100}%`,
  };
}

function BracketSample({ kind }: { kind: BracketKind }) {
  const layout = BRACKETS[kind];

  return (
    <>
      <div className="league-guide-bracket" aria-label={`${layout.title}の配置サンプル`}>
        <div className="league-guide-bracket__brand">BEYRate</div>
        <section className="league-guide-bracket__placements" aria-label="1位から4位記入欄">
          {[1, 2, 3, 4].map((place) => (
            <div key={place}><b>{place}位</b><span /></div>
          ))}
        </section>

        <svg
          className="league-guide-bracket__lines"
          viewBox={`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {layout.lines.map((line) => (
            <polyline
              key={line.id}
              points={line.points.map((point) => point.join(",")).join(" ")}
            />
          ))}
        </svg>

        {layout.entries.map((entry) => (
          <div
            className={`league-guide-bracket__entry league-guide-bracket__entry--${entry.side}`}
            style={absoluteStyle(entry.x, entry.y, ENTRY_WIDTH, ENTRY_HEIGHT)}
            key={entry.id}
          >
            {entry.side === "left" && (
              <strong className={layout.printSeedLabels ? "" : "league-guide-bracket__guide-label"}>
                {entry.label}
              </strong>
            )}
            <span className="league-guide-bracket__name" />
            {entry.side === "right" && (
              <strong className={layout.printSeedLabels ? "" : "league-guide-bracket__guide-label"}>
                {entry.label}
              </strong>
            )}
          </div>
        ))}

        {layout.scores.map((score) => (
          <span
            className="league-guide-bracket__score"
            style={absoluteStyle(score.x, score.y, SCORE_SIZE, SCORE_SIZE)}
            key={score.id}
          >
            スコア
          </span>
        ))}

        <svg
          className="league-guide-bracket__crown"
          style={absoluteStyle(622, layout.crownY, 170, 160)}
          viewBox="0 0 64 42"
          aria-label="優勝"
        >
          <path d="M7 10 L19 25 L31 8 L43 25 L57 10 L52 34 L12 34 Z" />
        </svg>

        <h4 className="league-guide-bracket__third-title">3位決定戦</h4>
        <span
          className="league-guide-bracket__third-name league-guide-bracket__third-name--left"
          aria-label="3位決定戦左記入欄"
        />
        <span
          className="league-guide-bracket__third-name league-guide-bracket__third-name--right"
          aria-label="3位決定戦右記入欄"
        />
      </div>
      <p className="league-guide-bracket-note">{layout.description}</p>
    </>
  );
}

export function LeagueGuideView() {
  const bracketTabId = useId();
  const formatTableTitleId = useId();
  const [currentCount, setCurrentCount] = useState<number | null>(null);
  const [showOnlyNearbyParticipantCounts, setShowOnlyNearbyParticipantCounts] = useState(false);
  const [bracketKind, setBracketKind] = useState<BracketKind>("4");

  const visibleRows = useMemo(() => {
    if (!showOnlyNearbyParticipantCounts || currentCount === null) {
      return FORMAT_ROWS;
    }
    return FORMAT_ROWS.filter((row) => Math.abs(row.participantCount - currentCount) <= 2);
  }, [currentCount, showOnlyNearbyParticipantCounts]);

  return (
    <section className="page-section league-guide-page" aria-labelledby="league-guide-title">
      <header className="page-heading league-guide-heading">
        <div>
          <p className="eyebrow">LEAGUE GUIDE</p>
          <h1 id="league-guide-title">{PAGE_LABELS["league-guide"]}</h1>
        </div>
        <p className="page-lead">
          参加人数から、予選リーグの人数・決勝進出条件・使用するトーナメント表を確認できます。
        </p>
      </header>

      <section className="league-guide-selector data-panel" aria-label="参加人数表示設定">
        <div>
          <span>PARTICIPANTS</span>
          <strong>{currentCount === null ? "ALL" : `${currentCount}人`}</strong>
        </div>
        <label>
          <span>現在の参加人数</span>
          <select
            value={currentCount ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              setCurrentCount(value ? Number(value) : null);
            }}
          >
            <option value="">すべて表示</option>
            {FORMAT_ROWS.map((row) => (
              <option value={row.participantCount} key={row.participantCount}>
                {row.participantCount}人
              </option>
            ))}
          </select>
        </label>
        <label className="league-guide-selector__check">
          <input
            type="checkbox"
            checked={showOnlyNearbyParticipantCounts}
            disabled={currentCount === null}
            onChange={(event) => setShowOnlyNearbyParticipantCounts(event.target.checked)}
          />
          <span>現在人数の±2人だけ表示</span>
        </label>
      </section>

      <section className="data-panel league-guide-table-panel">
        <header className="league-guide-panel-title">
          <div>
            <span>FORMAT MATRIX</span>
            <h2 id={formatTableTitleId}>参加人数別の大会形式</h2>
          </div>
          <strong>2–24 PLAYERS</strong>
        </header>
        <p className="league-guide-scroll-hint" aria-hidden="true">← 横にスワイプして全項目を表示 →</p>
        <div className="table-scroll" role="region" aria-labelledby={formatTableTitleId} tabIndex={0}>
          <table className="league-guide-table">
            <thead>
              <tr>
                <th>区分</th>
                <th>参加人数</th>
                <th>予選リーグ分け</th>
                <th>決勝進出</th>
                <th>使用トーナメント表</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row, index) => {
                const previousLeague = visibleRows[index - 1]?.leagueLabel;
                return (
                  <tr
                    className={row.participantCount === currentCount ? "league-guide-table__current" : ""}
                    key={row.participantCount}
                  >
                    <th className="league-guide-table__group" scope="row">
                      {previousLeague === row.leagueLabel ? "" : row.leagueLabel}
                    </th>
                    <th scope="row">{row.participantCount}人</th>
                    <td>{row.split}</td>
                    <td>{row.advance}</td>
                    <td>{row.bracket}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="league-guide-exception">
          <b>EXCEPTION</b>
          <div>
            <strong>1リーグ8人は各自7試合</strong>
            <p>参加者8人の1リーグは完全総当たりで各自7試合。複数リーグに8人の枠がある場合は従来どおり各自6試合です。</p>
          </div>
          <div>
            <strong>12〜15人はBYE（不戦勝）あり</strong>
            <p>12人トーナメント表を共用し、決勝進出者が入らない枠はBYE（不戦勝）として次戦へ進みます。</p>
          </div>
        </div>
      </section>

      <section className="data-panel league-guide-lottery">
        <header className="league-guide-panel-title">
          <div>
            <span>DRAW METHOD</span>
            <h2>リーグ抽選方法</h2>
          </div>
          <strong>RATING + DRAW</strong>
        </header>
        <div className="league-guide-lottery__steps">
          <article>
            <b>01</b>
            <div><strong>レート順を基準に並べる</strong><p>まず現在のリーグ分け用レートを高い順に並べます。</p></div>
          </article>
          <article>
            <b>02</b>
            <div><strong>同レートはランダム</strong><p>同じレートの参加者同士は抽選して順番を決めます。</p></div>
          </article>
          <article>
            <b>03</b>
            <div>
              <strong>リーグ境界の2人はレート差に関係なく抽選</strong>
              <p>いったんリーグ人数で区切った後、各境界の「上側の最後の1人」と「下側の最初の1人」は、レートの高低にかかわらず50%で入れ替えます。</p>
            </div>
          </article>
        </div>
      </section>

      <section className="data-panel league-guide-bracket-panel">
        <header className="league-guide-panel-title">
          <div>
            <span>BRACKET SAMPLE</span>
            <h2>BEYRate トーナメント表サンプル</h2>
          </div>
        </header>
        <div className="league-guide-bracket-tabs" role="tablist" aria-label="トーナメント表を選択" onKeyDown={moveHorizontalTab}>
          {BRACKET_KINDS.map((kind) => (
            <button
              type="button"
              role="tab"
              id={`${bracketTabId}-tab-${kind}`}
              aria-controls={`${bracketTabId}-panel-${kind}`}
              aria-selected={bracketKind === kind}
              tabIndex={bracketKind === kind ? 0 : -1}
              className={bracketKind === kind ? "league-guide-bracket-tab league-guide-bracket-tab--active" : "league-guide-bracket-tab"}
              onClick={() => setBracketKind(kind)}
              key={kind}
            >
              {kind}人トーナメント表
            </button>
          ))}
        </div>
        {BRACKET_KINDS.map(kind => {
          const isActive = bracketKind === kind;
          return (
            <div
              key={kind}
              id={`${bracketTabId}-panel-${kind}`}
              role="tabpanel"
              aria-labelledby={`${bracketTabId}-tab-${kind}`}
              tabIndex={isActive ? 0 : -1}
              hidden={!isActive}
              className={isActive ? "league-guide-bracket-wrap" : undefined}
            >
              {isActive && <BracketSample kind={kind} />}
            </div>
          );
        })}
      </section>
    </section>
  );
}
