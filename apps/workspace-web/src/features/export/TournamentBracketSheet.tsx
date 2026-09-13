import type { TournamentBracketTemplate } from "./tournamentBracket";

interface TournamentBracketSheetProps {
  template: TournamentBracketTemplate;
}

/** 名前とスコアを手書きできるA4横の空欄トーナメント表です。 */
export function TournamentBracketSheet({ template }: TournamentBracketSheetProps) {
  const maxMatchCount = Math.max(...template.rounds.map((round) => round.matches.length));

  return (
    <article
      className="tournament-bracket-sheet"
      data-round-count={template.rounds.length}
      data-max-match-count={maxMatchCount}
    >
      <header className="tournament-bracket-sheet__header">
        <h3>BeyRate</h3>
        <strong>トーナメント表</strong>
      </header>
      <div className="tournament-bracket-sheet__rounds">
        {template.rounds.map((round) => (
          <section className="tournament-bracket-round" key={round["round-label"]}>
            <h4>{round["round-label"]}</h4>
            <div className="tournament-bracket-round__matches">
              {round.matches.map((match) => (
                <div className="tournament-bracket-match" key={match["match-label"]}>
                  {match.slots.map((slotLabel, slotIndex) => (
                    <div className="tournament-bracket-slot" key={`${match["match-label"]}-${slotIndex}`}>
                      <span className="tournament-bracket-slot__hint">{slotLabel}</span>
                      <span className="tournament-bracket-slot__name" aria-label="名前記入欄" />
                      <span className="tournament-bracket-slot__score" aria-label="スコア記入欄" />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      {!!template["third-place-slots"] && (
        <section className="tournament-bracket-third-place">
          <h4>3位決定戦</h4>
          <div className="tournament-bracket-match">
            {template["third-place-slots"].map((slotLabel, slotIndex) => (
              <div className="tournament-bracket-slot" key={`third-${slotIndex}`}>
                <span className="tournament-bracket-slot__hint">{slotLabel}</span>
                <span className="tournament-bracket-slot__name" aria-label="名前記入欄" />
                <span className="tournament-bracket-slot__score" aria-label="スコア記入欄" />
              </div>
            ))}
          </div>
        </section>
      )}
    </article>
  );
}
