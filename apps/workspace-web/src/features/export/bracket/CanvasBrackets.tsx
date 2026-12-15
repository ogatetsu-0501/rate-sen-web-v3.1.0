import type { CSSProperties } from "react";
import type { TournamentBracketMatchTemplate, TournamentBracketTemplate, TournamentBracketSheetProps } from "../types";
import { PlacementFields } from "./BracketFields";

const THREE_LEAGUE_CANVAS_WIDTH = 1414;
const THREE_LEAGUE_CANVAS_HEIGHT = 1000;
const THREE_LEAGUE_ENTRY_WIDTH = 315;
const THREE_LEAGUE_ENTRY_HEIGHT = 50;
const THREE_LEAGUE_LEFT_ENTRY_X = 25;
const THREE_LEAGUE_RIGHT_ENTRY_X = 1074;
const THREE_LEAGUE_SCORE_SIZE = 50;
const THREE_LEAGUE_THIRD_NAME_WIDTH = 271;
const THREE_LEAGUE_THIRD_LEFT_X = 340;
const THREE_LEAGUE_THIRD_RIGHT_X = 803;
const THREE_LEAGUE_THIRD_NAME_Y = 910;
const FINAL_LEFT_X = 610;
const FINAL_RIGHT_X = 804;
const THREE_LEAGUE_FINAL_JOIN_Y = 550;
const THREE_LEAGUE_FINAL_STEM_TOP_Y = 400;
const THREE_LEAGUE_THIRD_STEM_TOP_Y = 850;
const THREE_LEAGUE_LINE_WIDTH = 16;

interface ThreeLeagueEntryLayout {
  id: string;
  label: string;
  side: "left" | "right";
  x: number;
  y: number;
}

interface ThreeLeagueScoreLayout {
  id: string;
  label: string;
  x: number;
  y: number;
}

interface ThreeLeagueEntryProps extends ThreeLeagueEntryLayout {}

interface ThreeLeagueScoreProps extends ThreeLeagueScoreLayout {}

interface ThreeLeagueThirdNameProps {
  label: string;
  side: "left" | "right";
}

function percent(value: number, whole: number): string {
  return `${(value / whole) * 100}%`;
}

function entryCenterY(entryY: number): number {
  return entryY + THREE_LEAGUE_ENTRY_HEIGHT / 2;
}

function ThreeLeagueEntry({ id, label, side, x, y }: ThreeLeagueEntryProps) {
  const style: CSSProperties = {
    left: percent(x, THREE_LEAGUE_CANVAS_WIDTH),
    top: percent(y, THREE_LEAGUE_CANVAS_HEIGHT),
    width: percent(THREE_LEAGUE_ENTRY_WIDTH, THREE_LEAGUE_CANVAS_WIDTH),
    height: percent(THREE_LEAGUE_ENTRY_HEIGHT, THREE_LEAGUE_CANVAS_HEIGHT),
  };

  return (
    <div
      className={`tournament-bracket-three-league__entry tournament-bracket-three-league__entry--${side}`}
      data-entry-id={id}
      style={style}
    >
      {side === "left" && <strong>{label}</strong>}
      <span className="tournament-bracket-three-league__entry-name" aria-label={`${label}名前記入欄`} />
      {side === "right" && <strong>{label}</strong>}
    </div>
  );
}

function ThreeLeagueScore({ id, label, x, y }: ThreeLeagueScoreProps) {
  return (
    <span
      className="tournament-bracket-three-league__score"
      data-score-id={id}
      aria-label={label}
      style={{
        left: percent(x, THREE_LEAGUE_CANVAS_WIDTH),
        top: percent(y, THREE_LEAGUE_CANVAS_HEIGHT),
        width: percent(THREE_LEAGUE_SCORE_SIZE, THREE_LEAGUE_CANVAS_WIDTH),
        height: percent(THREE_LEAGUE_SCORE_SIZE, THREE_LEAGUE_CANVAS_HEIGHT),
      }}
    >
      スコア
    </span>
  );
}

function ThreeLeagueThirdName({ label, side }: ThreeLeagueThirdNameProps) {
  const x = side === "left" ? THREE_LEAGUE_THIRD_LEFT_X : THREE_LEAGUE_THIRD_RIGHT_X;
  return (
    <span
      className="tournament-bracket-three-league__third-name"
      aria-label={`${label}名前記入欄`}
      style={{
        left: percent(x, THREE_LEAGUE_CANVAS_WIDTH),
        top: percent(THREE_LEAGUE_THIRD_NAME_Y, THREE_LEAGUE_CANVAS_HEIGHT),
        width: percent(THREE_LEAGUE_THIRD_NAME_WIDTH, THREE_LEAGUE_CANVAS_WIDTH),
        height: percent(50, THREE_LEAGUE_CANVAS_HEIGHT),
      }}
    />
  );
}

function ThreeLeagueCrown() {
  return (
    <svg
      className="tournament-bracket-three-league__crown"
      viewBox="0 0 64 42"
      role="img"
      aria-label="優勝"
    >
      <path d="M7 10 L19 25 L31 8 L43 25 L57 10 L52 34 L12 34 Z" />
    </svg>
  );
}

function directSeedLabel(match: TournamentBracketMatchTemplate): string {
  return match.slots.find((slot) => !slot.includes("勝者")) ?? "";
}


interface EightPlayerEntryLayout {
  id: string;
  slotLabel: string;
  side: "left" | "right";
  x: number;
  y: number;
}

function EightPlayerEntry({ id, slotLabel, side, x, y }: EightPlayerEntryLayout) {
  const style: CSSProperties = {
    left: percent(x, THREE_LEAGUE_CANVAS_WIDTH),
    top: percent(y, THREE_LEAGUE_CANVAS_HEIGHT),
    width: percent(THREE_LEAGUE_ENTRY_WIDTH, THREE_LEAGUE_CANVAS_WIDTH),
    height: percent(THREE_LEAGUE_ENTRY_HEIGHT, THREE_LEAGUE_CANVAS_HEIGHT),
  };

  return (
    <div
      className={`tournament-bracket-three-league__entry tournament-bracket-three-league__entry--${side}`}
      data-entry-id={id}
      data-slot-label={slotLabel}
      style={style}
    >
      {side === "left" && <strong aria-label={`${slotLabel}枠`} />}
      <span className="tournament-bracket-three-league__entry-name" aria-label={`${slotLabel}名前記入欄`} />
      {side === "right" && <strong aria-label={`${slotLabel}枠`} />}
    </div>
  );
}

/**
 * 1リーグ上位4人 / 2リーグ通常で共用する8人用紙です。
 * 紙は事前印刷するためA1/B1などの進出元文字は表示せず、管理画面の転記ガイドを正とします。
 * 配置はユーザー確定の8.jsonを基準にし、名前箱へ接続する線端だけは箱の縦中央へ自動追従します。
 */
export function EightPlayerManualBracket({ template }: TournamentBracketSheetProps) {
  const quarterfinal = template.rounds.find((round) => round["round-label"] === "準々決勝");
  if (!quarterfinal || quarterfinal.matches.length !== 4) {
    return null;
  }

  const qf = quarterfinal.matches;
  const entries: EightPlayerEntryLayout[] = [
    { id: "entry-left-top-outer", slotLabel: qf[0]?.slots[0] ?? "", side: "left", x: THREE_LEAGUE_LEFT_ENTRY_X, y: 200 },
    { id: "entry-left-top-inner", slotLabel: qf[0]?.slots[1] ?? "", side: "left", x: THREE_LEAGUE_LEFT_ENTRY_X, y: 369 },
    { id: "entry-left-bottom-outer", slotLabel: qf[1]?.slots[0] ?? "", side: "left", x: THREE_LEAGUE_LEFT_ENTRY_X, y: 750 },
    { id: "entry-left-bottom-inner", slotLabel: qf[1]?.slots[1] ?? "", side: "left", x: THREE_LEAGUE_LEFT_ENTRY_X, y: 581 },
    { id: "entry-right-top-outer", slotLabel: qf[2]?.slots[0] ?? "", side: "right", x: THREE_LEAGUE_RIGHT_ENTRY_X, y: 200 },
    { id: "entry-right-top-inner", slotLabel: qf[2]?.slots[1] ?? "", side: "right", x: THREE_LEAGUE_RIGHT_ENTRY_X, y: 369 },
    { id: "entry-right-bottom-outer", slotLabel: qf[3]?.slots[0] ?? "", side: "right", x: THREE_LEAGUE_RIGHT_ENTRY_X, y: 750 },
    { id: "entry-right-bottom-inner", slotLabel: qf[3]?.slots[1] ?? "", side: "right", x: THREE_LEAGUE_RIGHT_ENTRY_X, y: 581 },
  ];
  const entryById = new Map(entries.map((entry) => [entry.id, entry]));
  const y = (id: string): number => entryCenterY(entryById.get(id)?.y ?? 0);
  const leftEntryEdge = THREE_LEAGUE_LEFT_ENTRY_X + THREE_LEAGUE_ENTRY_WIDTH;
  const rightEntryEdge = THREE_LEAGUE_RIGHT_ENTRY_X;
  const canvasCenterX = THREE_LEAGUE_CANVAS_WIDTH / 2;
  const thirdCenterY = entryCenterY(THREE_LEAGUE_THIRD_NAME_Y);
  const thirdLeftEdge = THREE_LEAGUE_THIRD_LEFT_X + THREE_LEAGUE_THIRD_NAME_WIDTH;
  const thirdRightEdge = THREE_LEAGUE_THIRD_RIGHT_X;

  const scoreBoxes: ThreeLeagueScoreLayout[] = [
    { id: "score-l-qf-top-root", label: "左上準々決勝", x: 346.024, y: 408 },
    { id: "score-r-qf-top-root", label: "右上準々決勝", x: 1017.976, y: 408 },
    { id: "score-l-qf-bottom-root", label: "左下準々決勝", x: 346.024, y: 542 },
    { id: "score-r-qf-bottom-root", label: "右下準々決勝", x: 1017.976, y: 542 },
    { id: "score-l-qf-top-win", label: "左上準々決勝 勝上り", x: 346, y: 166 },
    { id: "score-r-qf-top-win", label: "右上準々決勝 勝上り", x: 1018, y: 166 },
    { id: "score-l-qf-bottom-win", label: "左下準々決勝 勝上り", x: 346, y: 784 },
    { id: "score-r-qf-bottom-win", label: "右下準々決勝 勝上り", x: 1018, y: 784 },
    { id: "score-l-semi-top", label: "左準決勝 上", x: 494, y: 248 },
    { id: "score-r-semi-top", label: "右準決勝 上", x: 870, y: 248 },
    { id: "score-l-semi-bottom", label: "左準決勝 下", x: 494, y: 702 },
    { id: "score-r-semi-bottom", label: "右準決勝 下", x: 870, y: 702 },
    { id: "score-final-left", label: "決勝 左", x: 642.974, y: 486 },
    { id: "score-final-right", label: "決勝 右", x: 721.026, y: 486 },
    { id: "score-third-left", label: "3位決定戦 左", x: 643.055, y: 871 },
    { id: "score-third-right", label: "3位決定戦 右", x: 720.945, y: 871 },
  ];

  const lineProps = {
    fill: "none",
    stroke: "#aeb2b8",
    strokeWidth: THREE_LEAGUE_LINE_WIDTH,
    strokeLinecap: "square",
    strokeLinejoin: "miter",
  } as const;

  return (
    <div className="tournament-bracket-three-league" aria-label="8人トーナメント表">
      <div className="tournament-bracket-three-league__brand">BEYRate</div>
      <PlacementFields includeThirdPlace={!!template["third-place-slots"]} />

      <svg
        className="tournament-bracket-three-league__lines"
        viewBox={`0 0 ${THREE_LEAGUE_CANVAS_WIDTH} ${THREE_LEAGUE_CANVAS_HEIGHT}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <polyline points={`${leftEntryEdge},${y("entry-left-top-outer")} 480,${y("entry-left-top-outer")} 480,${y("entry-left-top-inner")} ${leftEntryEdge},${y("entry-left-top-inner")}`} {...lineProps} />
        <polyline points={`${rightEntryEdge},${y("entry-right-top-outer")} 934,${y("entry-right-top-outer")} 934,${y("entry-right-top-inner")} ${rightEntryEdge},${y("entry-right-top-inner")}`} {...lineProps} />
        <polyline points={`${leftEntryEdge},${y("entry-left-bottom-outer")} 480,${y("entry-left-bottom-outer")} 480,${y("entry-left-bottom-inner")} ${leftEntryEdge},${y("entry-left-bottom-inner")}`} {...lineProps} />
        <polyline points={`${rightEntryEdge},${y("entry-right-bottom-outer")} 934,${y("entry-right-bottom-outer")} 934,${y("entry-right-bottom-inner")} ${rightEntryEdge},${y("entry-right-bottom-inner")}`} {...lineProps} />
        <polyline points={`480,312 ${FINAL_LEFT_X},312 ${FINAL_LEFT_X},500`} {...lineProps} />
        <polyline points={`934,312 ${FINAL_RIGHT_X},312 ${FINAL_RIGHT_X},500`} {...lineProps} />
        <polyline points={`480,688 ${FINAL_LEFT_X},688 ${FINAL_LEFT_X},500`} {...lineProps} />
        <polyline points={`934,688 ${FINAL_RIGHT_X},688 ${FINAL_RIGHT_X},500`} {...lineProps} />
        <polyline points={`${FINAL_LEFT_X},${THREE_LEAGUE_FINAL_JOIN_Y} ${FINAL_RIGHT_X},${THREE_LEAGUE_FINAL_JOIN_Y}`} {...lineProps} />
        <polyline points={`${canvasCenterX},${THREE_LEAGUE_FINAL_STEM_TOP_Y} ${canvasCenterX},${THREE_LEAGUE_FINAL_JOIN_Y}`} {...lineProps} />
        {!!template["third-place-slots"] && (
          <>
            <polyline points={`${thirdLeftEdge},${thirdCenterY} ${thirdRightEdge},${thirdCenterY}`} {...lineProps} />
            <polyline points={`${canvasCenterX},${THREE_LEAGUE_THIRD_STEM_TOP_Y} ${canvasCenterX},${thirdCenterY}`} {...lineProps} />
          </>
        )}
      </svg>

      {entries.map((entry) => (
        <EightPlayerEntry {...entry} key={entry.id} />
      ))}
      {scoreBoxes
        .filter((score) => !!template["third-place-slots"] || !score.id.startsWith("score-third-"))
        .map((score) => (
          <ThreeLeagueScore {...score} key={score.id} />
        ))}

      <ThreeLeagueCrown />
      {!!template["third-place-slots"] && (
        <>
          <h4 className="tournament-bracket-three-league__third-label">3位決定戦</h4>
          <ThreeLeagueThirdName side="left" label={template["third-place-slots"][0]} />
          <ThreeLeagueThirdName side="right" label={template["third-place-slots"][1]} />
        </>
      )}
    </div>
  );
}

export function isThreeLeagueStandardBracket(template: TournamentBracketTemplate): boolean {
  if (template["layout-kind"] === "three-league-standard") {
    return true;
  }
  return matchesLegacyThreeLeagueRounds(template.rounds);
}

function matchesRound(round: TournamentBracketTemplate["rounds"][number] | undefined, label: string, count: number): boolean {
  return round?.["round-label"] === label && round.matches.length === count;
}

function matchesLegacyThreeLeagueRounds(rounds: TournamentBracketTemplate["rounds"]): boolean {
  if (rounds.length !== 4) return false;
  const [preliminary, quarterfinal, semifinal, final] = rounds;
  return matchesRound(preliminary, "予備戦", 4)
    && matchesRound(quarterfinal, "準々決勝", 4)
    && matchesRound(semifinal, "準決勝", 2)
    && matchesRound(final, "決勝", 1);
}

export function ThreeLeagueStandardBracket({ template }: TournamentBracketSheetProps) {
  const [preliminary, quarterfinal] = template.rounds;
  if (!preliminary || !quarterfinal) {
    return null;
  }

  const prelim1 = preliminary.matches[0]?.slots ?? ["", ""];
  const prelim2 = preliminary.matches[1]?.slots ?? ["", ""];
  const prelim3 = preliminary.matches[2]?.slots ?? ["", ""];
  const prelim4 = preliminary.matches[3]?.slots ?? ["", ""];

  const leftEntries: ThreeLeagueEntryLayout[] = [
    { id: "entry-left-b3", label: prelim1[0], side: "left", x: THREE_LEAGUE_LEFT_ENTRY_X, y: 159 },
    { id: "entry-left-c3", label: prelim1[1], side: "left", x: THREE_LEAGUE_LEFT_ENTRY_X, y: 249 },
    { id: "entry-left-a1", label: directSeedLabel(quarterfinal.matches[0]), side: "left", x: THREE_LEAGUE_LEFT_ENTRY_X, y: 369 },
    { id: "entry-left-a4", label: directSeedLabel(quarterfinal.matches[1]), side: "left", x: THREE_LEAGUE_LEFT_ENTRY_X, y: 581 },
    { id: "entry-left-b1", label: prelim2[1], side: "left", x: THREE_LEAGUE_LEFT_ENTRY_X, y: 701 },
    { id: "entry-left-a6", label: prelim2[0], side: "left", x: THREE_LEAGUE_LEFT_ENTRY_X, y: 791 },
  ];

  const rightEntries: ThreeLeagueEntryLayout[] = [
    { id: "entry-right-a5", label: prelim3[0], side: "right", x: THREE_LEAGUE_RIGHT_ENTRY_X, y: 159 },
    { id: "entry-right-c1", label: prelim3[1], side: "right", x: THREE_LEAGUE_RIGHT_ENTRY_X, y: 249 },
    { id: "entry-right-a3", label: directSeedLabel(quarterfinal.matches[2]), side: "right", x: THREE_LEAGUE_RIGHT_ENTRY_X, y: 369 },
    { id: "entry-right-a2", label: directSeedLabel(quarterfinal.matches[3]), side: "right", x: THREE_LEAGUE_RIGHT_ENTRY_X, y: 581 },
    { id: "entry-right-c2", label: prelim4[0], side: "right", x: THREE_LEAGUE_RIGHT_ENTRY_X, y: 701 },
    { id: "entry-right-b2", label: prelim4[1], side: "right", x: THREE_LEAGUE_RIGHT_ENTRY_X, y: 791 },
  ];

  const entries = [...leftEntries, ...rightEntries];
  const entryById = new Map(entries.map((entry) => [entry.id, entry]));
  const y = (id: string): number => entryCenterY(entryById.get(id)?.y ?? 0);
  const leftEntryEdge = THREE_LEAGUE_LEFT_ENTRY_X + THREE_LEAGUE_ENTRY_WIDTH;
  const rightEntryEdge = THREE_LEAGUE_RIGHT_ENTRY_X;
  const canvasCenterX = THREE_LEAGUE_CANVAS_WIDTH / 2;
  const thirdCenterY = entryCenterY(THREE_LEAGUE_THIRD_NAME_Y);
  const thirdLeftEdge = THREE_LEAGUE_THIRD_LEFT_X + THREE_LEAGUE_THIRD_NAME_WIDTH;
  const thirdRightEdge = THREE_LEAGUE_THIRD_RIGHT_X;

  const scoreBoxes: ThreeLeagueScoreLayout[] = [
    { id: "score-l-r1-top-a", label: "左上1回戦 上", x: 346.034, y: 120 },
    { id: "score-r-r1-top-a", label: "右上1回戦 上", x: 1017.966, y: 120 },
    { id: "score-l-r1-bottom-b", label: "左下1回戦 下", x: 346.034, y: 830 },
    { id: "score-r-r1-bottom-b", label: "右下1回戦 下", x: 1017.966, y: 830 },
    { id: "score-l-r1-top-b", label: "左上1回戦 下", x: 346.034, y: 288 },
    { id: "score-r-r1-top-b", label: "右上1回戦 下", x: 1017.966, y: 288 },
    { id: "score-l-r1-bottom-a", label: "左下1回戦 上", x: 346.034, y: 662 },
    { id: "score-r-r1-bottom-a", label: "右下1回戦 上", x: 1017.966, y: 662 },
    { id: "score-l-r2-top", label: "左上2回戦", x: 444.024, y: 408 },
    { id: "score-r-r2-top", label: "右上2回戦", x: 919.976, y: 408 },
    { id: "score-l-r2-bottom", label: "左下2回戦", x: 444.024, y: 542 },
    { id: "score-r-r2-bottom", label: "右下2回戦", x: 919.976, y: 542 },
    { id: "score-l-r2-top-win", label: "左上2回戦 勝上り", x: 444.024, y: 165 },
    { id: "score-r-r2-top-win", label: "右上2回戦 勝上り", x: 919.976, y: 165 },
    { id: "score-l-r2-bottom-win", label: "左下2回戦 勝上り", x: 444.024, y: 785 },
    { id: "score-r-r2-bottom-win", label: "右下2回戦 勝上り", x: 919.976, y: 785 },
    { id: "score-l-semi-top", label: "左準決勝 上", x: 533.954, y: 248 },
    { id: "score-r-semi-top", label: "右準決勝 上", x: 830.046, y: 248 },
    { id: "score-l-semi-bottom", label: "左準決勝 下", x: 533.954, y: 702 },
    { id: "score-r-semi-bottom", label: "右準決勝 下", x: 830.046, y: 702 },
    { id: "score-final-left", label: "決勝 左", x: 642.974, y: 486 },
    { id: "score-final-right", label: "決勝 右", x: 721.026, y: 486 },
    { id: "score-third-left", label: "3位決定戦 左", x: 643.055, y: 871 },
    { id: "score-third-right", label: "3位決定戦 右", x: 720.945, y: 871 },
  ];

  const lineProps = {
    fill: "none",
    stroke: "#aeb2b8",
    strokeWidth: THREE_LEAGUE_LINE_WIDTH,
    strokeLinecap: "square",
    strokeLinejoin: "miter",
  } as const;

  return (
    <div className="tournament-bracket-three-league" aria-label="3リーグ通常トーナメント表">
      <div className="tournament-bracket-three-league__brand">BEYRate</div>
      <PlacementFields includeThirdPlace={!!template["third-place-slots"]} />

      <svg
        className="tournament-bracket-three-league__lines"
        viewBox={`0 0 ${THREE_LEAGUE_CANVAS_WIDTH} ${THREE_LEAGUE_CANVAS_HEIGHT}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {/* 1回戦: 名前枠の右端/左端と縦中央へ自動接続 */}
        <polyline points={`${leftEntryEdge},${y("entry-left-b3")} 430,${y("entry-left-b3")} 430,${y("entry-left-c3")} ${leftEntryEdge},${y("entry-left-c3")}`} {...lineProps} />
        <polyline points={`${rightEntryEdge},${y("entry-right-a5")} 984,${y("entry-right-a5")} 984,${y("entry-right-c1")} ${rightEntryEdge},${y("entry-right-c1")}`} {...lineProps} />
        <polyline points={`${leftEntryEdge},${y("entry-left-a6")} 430,${y("entry-left-a6")} 430,${y("entry-left-b1")} ${leftEntryEdge},${y("entry-left-b1")}`} {...lineProps} />
        <polyline points={`${rightEntryEdge},${y("entry-right-b2")} 984,${y("entry-right-b2")} 984,${y("entry-right-c2")} ${rightEntryEdge},${y("entry-right-c2")}`} {...lineProps} />

        {/* 2回戦: A1/A4/A3/A2 側の線端も名前枠の縦中央へ自動接続 */}
        <polyline points={`430,229 520,229 520,${y("entry-left-a1")} ${leftEntryEdge},${y("entry-left-a1")}`} {...lineProps} />
        <polyline points={`984,229 894,229 894,${y("entry-right-a3")} ${rightEntryEdge},${y("entry-right-a3")}`} {...lineProps} />
        <polyline points={`430,771 520,771 520,${y("entry-left-a4")} ${leftEntryEdge},${y("entry-left-a4")}`} {...lineProps} />
        <polyline points={`984,771 894,771 894,${y("entry-right-a2")} ${rightEntryEdge},${y("entry-right-a2")}`} {...lineProps} />

        {/* 準決勝・決勝・王冠下線: v8確定座標 */}
        <polyline points={`520,312 ${FINAL_LEFT_X},312 ${FINAL_LEFT_X},500`} {...lineProps} />
        <polyline points={`894,312 ${FINAL_RIGHT_X},312 ${FINAL_RIGHT_X},500`} {...lineProps} />
        <polyline points={`520,688 ${FINAL_LEFT_X},688 ${FINAL_LEFT_X},500`} {...lineProps} />
        <polyline points={`894,688 ${FINAL_RIGHT_X},688 ${FINAL_RIGHT_X},500`} {...lineProps} />
        <polyline points={`${FINAL_LEFT_X},${THREE_LEAGUE_FINAL_JOIN_Y} ${FINAL_RIGHT_X},${THREE_LEAGUE_FINAL_JOIN_Y}`} {...lineProps} />
        <polyline points={`${canvasCenterX},${THREE_LEAGUE_FINAL_STEM_TOP_Y} ${canvasCenterX},${THREE_LEAGUE_FINAL_JOIN_Y}`} {...lineProps} />

        {/* 3位決定戦: 箱間線と中央線を別要素に分割。箱側Yは縦中央へ追従 */}
        {!!template["third-place-slots"] && (
          <>
            <polyline points={`${thirdLeftEdge},${thirdCenterY} ${thirdRightEdge},${thirdCenterY}`} {...lineProps} />
            <polyline points={`${canvasCenterX},${THREE_LEAGUE_THIRD_STEM_TOP_Y} ${canvasCenterX},${thirdCenterY}`} {...lineProps} />
          </>
        )}
      </svg>

      {entries.map((entry) => (
        <ThreeLeagueEntry {...entry} key={entry.id} />
      ))}

      {scoreBoxes
        .filter((score) => !!template["third-place-slots"] || !score.id.startsWith("score-third-"))
        .map((score) => (
          <ThreeLeagueScore {...score} key={score.id} />
        ))}

      <ThreeLeagueCrown />

      {!!template["third-place-slots"] && (
        <>
          <h4 className="tournament-bracket-three-league__third-label">3位決定戦</h4>
          <ThreeLeagueThirdName side="left" label={template["third-place-slots"][0]} />
          <ThreeLeagueThirdName side="right" label={template["third-place-slots"][1]} />
        </>
      )}
    </div>
  );
}
