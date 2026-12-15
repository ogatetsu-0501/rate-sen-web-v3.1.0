import { MAX_MATCH_SCORE } from "@shared/constants";

const SCORE_OPTIONS = Array.from({ length: MAX_MATCH_SCORE + 1 }, (_, score) => score);

interface MatchScoreButtonsProps {
  name: string;
  side: 1 | 2;
  selectedScore: number | null;
  isEditable: boolean;
  onSelect: (score: number) => void;
}

/** 得点0を未入力とは区別し、どちらの対戦者にも同じ範囲と表示を用いる。 */
export function MatchScoreButtons({ name, side, selectedScore, isEditable, onSelect }: MatchScoreButtonsProps) {
  return (
    <div className="score-player">
      <h3>{name}</h3>
      <div className="score-buttons" role="group" aria-label={`対戦者${side}のスコア`}>
        {SCORE_OPTIONS.map(score => (
          <button
            className={selectedScore === score ? "score-button score-button--selected" : "score-button"}
            type="button"
            key={score}
            aria-pressed={selectedScore === score}
            disabled={!isEditable}
            onClick={() => onSelect(score)}
          >{score}</button>
        ))}
      </div>
    </div>
  );
}
