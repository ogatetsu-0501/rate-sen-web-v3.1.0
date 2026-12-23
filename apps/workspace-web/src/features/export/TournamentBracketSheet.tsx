import type { TournamentBracketSheetProps } from "./types";
import { BilateralBracket, StandardBracket } from "./bracket/FlowBrackets";
import { EightPlayerManualBracket, isThreeLeagueStandardBracket, ThreeLeagueStandardBracket } from "./bracket/CanvasBrackets";
import { ThirtyTwoPlayerBracket } from "./bracket/ThirtyTwoPlayerBracket";
import "./tournament-bracket-bilateral.css";
import "./print/tournament-bracket-bilateral.css";
import "./tournament-bracket-three-league-standard.css";
import "./print/tournament-bracket-three-league-standard.css";
import "./tournament-bracket-thirty-two.css";

const BRACKET_LAYOUTS = {
  "eight-player-manual": { Bracket: EightPlayerManualBracket, showsHeader: false },
  "three-league-standard": { Bracket: ThreeLeagueStandardBracket, showsHeader: false },
  "thirty-two-player": { Bracket: ThirtyTwoPlayerBracket, showsHeader: false },
  bilateral: { Bracket: BilateralBracket, showsHeader: true },
  standard: { Bracket: StandardBracket, showsHeader: true },
} as const;

function bracketLayout(template: TournamentBracketSheetProps["template"]): keyof typeof BRACKET_LAYOUTS {
  if (template["layout-kind"] === "eight-player-manual") return "eight-player-manual";
  if (template["layout-kind"] === "thirty-two-player") return "thirty-two-player";
  if (isThreeLeagueStandardBracket(template)) return "three-league-standard";
  const { rounds } = template;
  const semifinalRound = rounds.at(-2);
  const finalRound = rounds.at(-1);
  const canUseBilateralSheet = rounds.length >= 2 && rounds.length <= 4;
  const hasTwoSemifinalsAndOneFinal = semifinalRound?.matches.length === 2 && finalRound?.matches.length === 1;
  if (canUseBilateralSheet && hasTwoSemifinalsAndOneFinal) return "bilateral";
  return "standard";
}

export function TournamentBracketSheet({ template }: TournamentBracketSheetProps) {
  const maxMatchCount = Math.max(...template.rounds.map((round) => round.matches.length));
  const layout = bracketLayout(template);
  const { Bracket, showsHeader } = BRACKET_LAYOUTS[layout];

  return (
    <article
      className="tournament-bracket-sheet"
      data-layout={layout}
      data-round-count={template.rounds.length}
      data-max-match-count={maxMatchCount}
    >
      {showsHeader && (
        <header className="tournament-bracket-sheet__header">
          <h3>BeyRate</h3>
          <div>
            <strong>トーナメント表</strong>
            <small>名前・勝敗・得点を記入</small>
          </div>
        </header>
      )}
      <Bracket template={template} />
    </article>
  );
}
