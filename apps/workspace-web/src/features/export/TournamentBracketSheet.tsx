import type { TournamentBracketSheetProps } from "./bracket/BracketFields";
import { BilateralBracket, StandardBracket } from "./bracket/FlowBrackets";
import { EightPlayerManualBracket, isThreeLeagueStandardBracket, ThreeLeagueStandardBracket } from "./bracket/CanvasBrackets";
import "./tournament-bracket-bilateral.css";
import "./print/tournament-bracket-bilateral.css";
import "./tournament-bracket-three-league-standard.css";
import "./print/tournament-bracket-three-league-standard.css";

export function TournamentBracketSheet({ template }: TournamentBracketSheetProps) {
  const maxMatchCount = Math.max(...template.rounds.map((round) => round.matches.length));
  const semifinalRound = template.rounds.at(-2);
  const finalRound = template.rounds.at(-1);
  const useEightPlayerManualLayout = template["layout-kind"] === "eight-player-manual";
  const useThreeLeagueStandardLayout = isThreeLeagueStandardBracket(template);
  const useBilateralLayout = (
    !useEightPlayerManualLayout
    && !useThreeLeagueStandardLayout
    && template.rounds.length >= 2
    && template.rounds.length <= 4
    && semifinalRound?.matches.length === 2
    && finalRound?.matches.length === 1
  );
  const layout = useEightPlayerManualLayout
    ? "eight-player-manual"
    : useThreeLeagueStandardLayout
      ? "three-league-standard"
      : useBilateralLayout
        ? "bilateral"
        : "standard";

  return (
    <article
      className="tournament-bracket-sheet"
      data-layout={layout}
      data-round-count={template.rounds.length}
      data-max-match-count={maxMatchCount}
    >
      {!useEightPlayerManualLayout && !useThreeLeagueStandardLayout && (
        <header className="tournament-bracket-sheet__header">
          <h3>BeyRate</h3>
          <div>
            <strong>トーナメント表</strong>
            <small>名前・勝敗・得点を記入</small>
          </div>
        </header>
      )}
      {useEightPlayerManualLayout ? (
        <EightPlayerManualBracket template={template} />
      ) : useThreeLeagueStandardLayout ? (
        <ThreeLeagueStandardBracket template={template} />
      ) : useBilateralLayout ? (
        <BilateralBracket template={template} />
      ) : (
        <StandardBracket template={template} />
      )}
    </article>
  );
}
