import type { TournamentBracketSheetProps } from "../types";

// A4横比率のキャンバスを左右16枠に分け、線と記入欄を同じ座標系で描きます。
const WIDTH = 1414;
const HEIGHT = 1000;
const NAME_X = 24;
const NAME_WIDTH = 210;
const NAME_HEIGHT = 40;
const FIRST_ROUND_SCORE_WIDTH = 36;
// 32人用紙は隣接する試合のスコア欄同士が重ならない高さに抑える。
const FIRST_ROUND_SCORE_HEIGHT = 22;
const FIRST_ROUND_SCORE_GAP = 3;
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

function Entry({ x, y, label, position }: { x: number; y: number; label: string; position: number }) {
  const top = y - NAME_HEIGHT / 2;
  return (
    <g data-slot-position={position} data-slot-label={label} aria-label={`${position}枠 ${label} 名前記入欄`}>
      <rect className="bracket-32__box" x={x} y={top} width={NAME_WIDTH} height={NAME_HEIGHT} />
      <line className="bracket-32__box-line" x1={x + 44} y1={top} x2={x + 44} y2={top + NAME_HEIGHT} />
      <text className="bracket-32__slot-label" x={x + 22} y={y}>{label}</text>
    </g>
  );
}

interface ScoreProps {
  x: number;
  lineY: number;
  side: "above" | "below";
  label: string;
  firstRound?: boolean;
}

function Score({ x, lineY, side, label, firstRound = false }: ScoreProps) {
  // 8人用紙と同様、線を横切らず上側出場者のスコアは結線上、下側は結線下に置く。
  const width = firstRound ? FIRST_ROUND_SCORE_WIDTH : LATER_SCORE_SIZE;
  const height = firstRound ? FIRST_ROUND_SCORE_HEIGHT : LATER_SCORE_SIZE;
  const gap = firstRound ? FIRST_ROUND_SCORE_GAP : LATER_SCORE_GAP;
  const top = side === "above" ? lineY - gap - height : lineY + gap;
  return (
    <g data-score-label={label} data-line-y={lineY} data-score-side={side} aria-label={`${label} 得点記入欄`}>
      <rect className="bracket-32__box" x={x - width / 2} y={top} width={width} height={height} />
      <text className="bracket-32__score-label" x={x} y={top + height / 2}>スコア</text>
    </g>
  );
}

function ThirdPlace({ y }: { y: number }) {
  return (
    <g aria-label="3位決定戦">
      <text className="bracket-32__round-label" x={CENTER_X} y={y}>3位決定戦</text>
      {[0, 1].map((index) => (
        <g key={index} aria-label={`準決勝${index + 1}敗者 名前・得点記入欄`}>
          <rect className="bracket-32__box" x={CENTER_X - 91} y={y + 15 + 42 * index} width={182} height={36} />
          <line className="bracket-32__box-line" x1={CENTER_X + 52} y1={y + 15 + 42 * index} x2={CENTER_X + 52} y2={y + 51 + 42 * index} />
          <text className="bracket-32__score-label" x={CENTER_X + 72} y={y + 33 + 42 * index}>スコア</text>
        </g>
      ))}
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
  const roundHeadings = [];
  for (const right of [false, true]) {
    const sideStart = right ? 16 : 0;
    const nameEdge = NAME_X + NAME_WIDTH;
    let previousX = nameEdge;
    let previousYs = Array.from({ length: 16 }, (_, index) => FIRST_Y + SLOT_STEP * index);

    for (let index = 0; index < previousYs.length; index += 1) {
      const position = sideStart + index + 1;
      entries.push(<Entry key={position} position={position} label={labels[position - 1]} x={right ? WIDTH - nameEdge : NAME_X} y={previousYs[index]} />);
    }

    for (let roundIndex = 0; roundIndex < ROUND_X.length; roundIndex += 1) {
      const nextX = ROUND_X[roundIndex];
      const sourceX = mirroredX(previousX, right);
      const targetX = mirroredX(nextX, right);
      const first = roundIndex === 0;
      const scoreWidth = first ? FIRST_ROUND_SCORE_WIDTH : LATER_SCORE_SIZE;
      // スコア欄の横位置は出場枠・直前の対戦の結線端にそろえる。
      const scoreX = sourceX + (right ? -1 : 1) * (6 + scoreWidth / 2);
      const currentYs: number[] = [];
      const round = template.rounds[roundIndex];
      const sideMatchOffset = right ? previousYs.length / 2 : 0;
      roundHeadings.push(<text key={`${right}-${roundIndex}`} className="bracket-32__round-label" x={(sourceX + targetX) / 2} y={54}>{round["round-label"]}</text>);
      for (let index = 0; index < previousYs.length; index += 2) {
        const top = previousYs[index];
        const bottom = previousYs[index + 1];
        const match = round.matches[sideMatchOffset + index / 2];
        const label = match["match-label"];
        segments.push(<path key={label} data-match-label={label} className="bracket-32__branch" d={`M ${sourceX} ${top} H ${targetX} V ${bottom} H ${sourceX}`} />);
        scores.push(<Score key={`${label}-1`} x={scoreX} lineY={top} side="above" label={`${label} 1`} firstRound={first} />);
        scores.push(<Score key={`${label}-2`} x={scoreX} lineY={bottom} side="below" label={`${label} 2`} firstRound={first} />);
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
      <text className="bracket-32__brand" x={24} y={26}>BEYRate</text>
      <text className="bracket-32__title" x={CENTER_X} y={26}>32人トーナメント表</text>
      <text className="bracket-32__note" x={WIDTH - 24} y={26}>名前・得点を記入／勝者は結線をたどる</text>
      {roundHeadings}
      {segments}
      <path className="bracket-32__branch" data-match-label="決勝1" d={`M ${SEMIFINAL_X} ${finalY} H ${WIDTH - SEMIFINAL_X} M ${CENTER_X} ${finalY} V 388`} />
      {entries}
      {scores}
      <text className="bracket-32__round-label" x={CENTER_X} y={515}>決勝</text>
      <Score x={(SEMIFINAL_X + CENTER_X) / 2} lineY={finalY} side="above" label="決勝1 1" />
      <Score x={WIDTH - (SEMIFINAL_X + CENTER_X) / 2} lineY={finalY} side="above" label="決勝1 2" />
      <text className="bracket-32__round-label" x={CENTER_X} y={323}>優勝</text>
      <rect className="bracket-32__box" x={CENTER_X - 91} y={338} width={182} height={50} aria-label="優勝者記入欄" />
      {includeThirdPlace && <ThirdPlace y={620} />}
      {(includeThirdPlace ? [1, 2, 3, 4] : [1, 2]).map((place) => (
        <Place key={place} place={place} y={773 + 39 * (place - 1)} />
      ))}
    </svg>
  );
}
