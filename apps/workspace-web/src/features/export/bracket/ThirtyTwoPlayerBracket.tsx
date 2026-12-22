import type { TournamentBracketSheetProps } from "../types";
import { TournamentCrownShape } from "./BracketFields";

// A4横比率のキャンバスを左右16枠に分け、線と記入欄を同じ座標系で描きます。
const WIDTH = 1414;
const HEIGHT = 1000;
const NAME_X = 24;
const NAME_WIDTH = 210;
const NAME_HEIGHT = 40;
// 1回戦のスコアは名前欄へ連結し、名前欄と同じ高さを確保する。
const FIRST_ROUND_SCORE_WIDTH = 42;
const LATER_SCORE_SIZE = 38;
const LATER_SCORE_GAP = 7;
const SEMIFINAL_X = 590;
const ROUND_X = [285, 390, 490, SEMIFINAL_X];
const CENTER_X = WIDTH / 2;
const FIRST_Y = 100;
const SLOT_STEP = 52;

function mirroredX(x: number, right: boolean) {
  return right ? WIDTH - x : x;
}

function Entry({ x, y, label, position, right }: { x: number; y: number; label: string; position: number; right: boolean }) {
  const top = y - NAME_HEIGHT / 2;
  const dividerX = right ? x + NAME_WIDTH - 44 : x + 44;
  const labelX = right ? x + NAME_WIDTH - 22 : x + 22;
  return (
    <g data-slot-position={position} data-slot-label={label} aria-label={`${position}枠 ${label} 名前記入欄`}>
      <rect className="bracket-32__box" x={x} y={top} width={NAME_WIDTH} height={NAME_HEIGHT} />
      <line className="bracket-32__box-line" x1={dividerX} y1={top} x2={dividerX} y2={top + NAME_HEIGHT} />
      <text className="bracket-32__slot-label" x={labelX} y={y}>{label}</text>
    </g>
  );
}

interface ScoreProps {
  x: number;
  lineY: number;
  side: "above" | "below" | "inline";
  label: string;
}

function Score({ x, lineY, side, label }: ScoreProps) {
  // 1回戦だけ名前欄に連結する。以後は従来の8人用紙と同じ上下配置。
  const inline = side === "inline";
  const width = inline ? FIRST_ROUND_SCORE_WIDTH : LATER_SCORE_SIZE;
  const height = inline ? NAME_HEIGHT : LATER_SCORE_SIZE;
  const top = inline ? lineY - height / 2 : side === "above" ? lineY - LATER_SCORE_GAP - height : lineY + LATER_SCORE_GAP;
  return (
    <g data-score-label={label} data-line-y={lineY} data-score-side={side} aria-label={`${label} 得点記入欄`}>
      <rect className="bracket-32__box" x={x - width / 2} y={top} width={width} height={height} />
      <text className="bracket-32__score-label" x={x} y={top + height / 2}>スコア</text>
    </g>
  );
}

function ThirdPlace() {
  // 8人用紙と同じ左右の名前欄、中央の結線とその上のスコア欄を紙の下端へ置く。
  // 最終選手欄の下に確保した空間なので、32人のトーナメント木と交わらない。
  const lineY = 960;
  const leftEdge = CENTER_X - 102;
  const rightEdge = CENTER_X + 102;
  const nameWidth = 271;
  return (
    <g aria-label="3位決定戦">
      <text className="bracket-32__round-label" x={CENTER_X} y={903}>3位決定戦</text>
      <path className="bracket-32__branch" data-third-place-connector="true" d={`M ${leftEdge} ${lineY} H ${rightEdge} M ${CENTER_X} ${lineY} V 918`} />
      <rect className="bracket-32__box" data-third-place-name="1" x={leftEdge - nameWidth} y={lineY - NAME_HEIGHT / 2} width={nameWidth} height={NAME_HEIGHT} aria-label="準決勝1敗者 名前記入欄" />
      <rect className="bracket-32__box" data-third-place-name="2" x={rightEdge} y={lineY - NAME_HEIGHT / 2} width={nameWidth} height={NAME_HEIGHT} aria-label="準決勝2敗者 名前記入欄" />
      <Score x={(leftEdge + CENTER_X) / 2} lineY={lineY} side="above" label="3位決定戦 1" />
      <Score x={(rightEdge + CENTER_X) / 2} lineY={lineY} side="above" label="3位決定戦 2" />
    </g>
  );
}

function Place({ place, y }: { place: number; y: number }) {
  return (
    <g aria-label={`${place}位記入欄`}>
      <rect className="bracket-32__box" x={CENTER_X - 91} y={y} width={182} height={34} />
      <line className="bracket-32__box-line" x1={CENTER_X - 48} y1={y} x2={CENTER_X - 48} y2={y + 34} />
      <text className="bracket-32__slot-label" x={CENTER_X - 69.5} y={y + 17}>{place}位</text>
    </g>
  );
}

/** 32枠を1枚に収める対称の記入用トーナメント木。 */
export function ThirtyTwoPlayerBracket({ template }: TournamentBracketSheetProps) {
  const firstRound = template.rounds[0];
  const labels = firstRound?.matches.flatMap((match) => match.slots) ?? [];
  if (labels.length !== 32 || template.rounds.length !== 5) return null;

  const entries = [];
  const segments = [];
  const scores = [];
  for (const right of [false, true]) {
    const sideStart = right ? 16 : 0;
    const nameEdge = NAME_X + NAME_WIDTH;
    let previousX = nameEdge;
    let previousYs = Array.from({ length: 16 }, (_, index) => FIRST_Y + SLOT_STEP * index);

    for (let index = 0; index < previousYs.length; index += 1) {
      const position = sideStart + index + 1;
      entries.push(<Entry key={position} position={position} label={labels[position - 1]} right={right} x={right ? WIDTH - nameEdge : NAME_X} y={previousYs[index]} />);
    }

    for (let roundIndex = 0; roundIndex < ROUND_X.length; roundIndex += 1) {
      const nextX = ROUND_X[roundIndex];
      const first = roundIndex === 0;
      // 1回戦は名前欄＋スコア欄の内側端から線を出す。スコア欄を結線で横切らない。
      const sourceX = mirroredX(previousX + (first ? FIRST_ROUND_SCORE_WIDTH : 0), right);
      const targetX = mirroredX(nextX, right);
      const direction = right ? -1 : 1;
      const scoreX = first
        ? sourceX - direction * FIRST_ROUND_SCORE_WIDTH / 2
        : sourceX + direction * (6 + LATER_SCORE_SIZE / 2);
      const currentYs: number[] = [];
      const round = template.rounds[roundIndex];
      const sideMatchOffset = right ? previousYs.length / 2 : 0;
      for (let index = 0; index < previousYs.length; index += 2) {
        const top = previousYs[index];
        const bottom = previousYs[index + 1];
        const match = round.matches[sideMatchOffset + index / 2];
        const label = match["match-label"];
        segments.push(<path key={label} data-match-label={label} className="bracket-32__branch" d={`M ${sourceX} ${top} H ${targetX} V ${bottom} H ${sourceX}`} />);
        scores.push(<Score key={`${label}-1`} x={scoreX} lineY={top} side={first ? "inline" : "above"} label={`${label} 1`} />);
        scores.push(<Score key={`${label}-2`} x={scoreX} lineY={bottom} side={first ? "inline" : "below"} label={`${label} 2`} />);
        currentYs.push((top + bottom) / 2);
      }
      previousYs = currentYs;
      previousX = nextX;
    }
  }

  const finalY = FIRST_Y + SLOT_STEP * 7.5;
  const includeThirdPlace = !!template["third-place-slots"];
  return (
    <svg className="bracket-32" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="32人トーナメント表">
      <text className="bracket-32__brand" x={CENTER_X} y={39}>BEYRate</text>
      {segments}
      <path className="bracket-32__branch" data-match-label="決勝1" d={`M ${SEMIFINAL_X} ${finalY} H ${WIDTH - SEMIFINAL_X} M ${CENTER_X} ${finalY} V 388`} />
      {entries}
      {scores}
      <Score x={(SEMIFINAL_X + CENTER_X) / 2} lineY={finalY} side="above" label="決勝1 1" />
      <Score x={WIDTH - (SEMIFINAL_X + CENTER_X) / 2} lineY={finalY} side="above" label="決勝1 2" />
      <svg x={CENTER_X - 85} y={296} width={170} height={112} viewBox="0 0 64 42" role="img" aria-label="優勝">
        <TournamentCrownShape />
      </svg>
      {includeThirdPlace && <ThirdPlace />}
      {(includeThirdPlace ? [1, 2, 3, 4] : [1, 2]).map((place) => (
        <Place key={place} place={place} y={98 + 39 * (place - 1)} />
      ))}
    </svg>
  );
}
