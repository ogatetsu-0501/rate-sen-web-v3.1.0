import type {
  TournamentBracketMatchTemplate,
  TournamentBracketTemplate,
} from "./tournamentBracket";

interface TournamentBracketSheetProps {
  template: TournamentBracketTemplate;
}

interface BracketSlotProps {
  slotLabel: string;
}

function BracketSlot({ slotLabel }: BracketSlotProps) {
  return (
    <div className="tournament-bracket-slot">
      <span className="tournament-bracket-slot__hint">{slotLabel}</span>
      <span className="tournament-bracket-slot__name" aria-label="名前記入欄" />
      <span className="tournament-bracket-slot__result" aria-label="勝敗記入欄">
        <small>勝敗</small>
      </span>
      <span className="tournament-bracket-slot__score" aria-label="得点記入欄">
        <small>得点</small>
      </span>
    </div>
  );
}

interface BracketMatchProps {
  match: TournamentBracketMatchTemplate;
  connector?: "left" | "right" | "none";
}

function BracketMatch({ match, connector = "none" }: BracketMatchProps) {
  return (
    <div
      className={`tournament-bracket-match tournament-bracket-match--connect-${connector}`}
      data-match-label={match["match-label"]}
    >
      {match.slots.map((slotLabel, slotIndex) => (
        <BracketSlot
          slotLabel={slotLabel}
          key={`${match["match-label"]}-${slotIndex}`}
        />
      ))}
    </div>
  );
}

function PlacementFields() {
  return (
    <section className="tournament-bracket-placements" aria-label="最終順位記入欄">
      {[1, 2, 3, 4].map((place) => (
        <div className="tournament-bracket-placement" key={place}>
          <strong>{place}位</strong>
          <span aria-label={`${place}位記入欄`} />
        </div>
      ))}
    </section>
  );
}

function SeededSixteenBracket({ template }: TournamentBracketSheetProps) {
  const firstRound = template.rounds[0]?.matches ?? [];
  const quarterfinals = template.rounds[1]?.matches ?? [];
  const semifinals = template.rounds[2]?.matches ?? [];
  const finalMatch = template.rounds[3]?.matches[0];

  const leftFirstRound = firstRound.slice(0, 4);
  const rightFirstRound = firstRound.slice(4, 8);
  const leftQuarterfinals = quarterfinals.slice(0, 2);
  const rightQuarterfinals = quarterfinals.slice(2, 4);
  const leftSemifinal = semifinals.slice(0, 1);
  const rightSemifinal = semifinals.slice(1, 2);

  return (
    <div className="tournament-bracket-sixteen">
      <section className="tournament-bracket-sixteen__side tournament-bracket-sixteen__side--left">
        <div className="tournament-bracket-sixteen__column tournament-bracket-sixteen__column--first">
          <h4>{template.rounds[0]?.["round-label"]}</h4>
          <div className="tournament-bracket-sixteen__matches tournament-bracket-sixteen__matches--four">
            {leftFirstRound.map((match) => (
              <BracketMatch match={match} connector="right" key={match["match-label"]} />
            ))}
          </div>
        </div>
        <div className="tournament-bracket-sixteen__column tournament-bracket-sixteen__column--quarter">
          <h4>{template.rounds[1]?.["round-label"]}</h4>
          <div className="tournament-bracket-sixteen__matches tournament-bracket-sixteen__matches--two">
            {leftQuarterfinals.map((match) => (
              <BracketMatch match={match} connector="right" key={match["match-label"]} />
            ))}
          </div>
        </div>
        <div className="tournament-bracket-sixteen__column tournament-bracket-sixteen__column--semi">
          <h4>{template.rounds[2]?.["round-label"]}</h4>
          <div className="tournament-bracket-sixteen__matches tournament-bracket-sixteen__matches--one">
            {leftSemifinal.map((match) => (
              <BracketMatch match={match} connector="right" key={match["match-label"]} />
            ))}
          </div>
        </div>
      </section>

      <section className="tournament-bracket-sixteen__center">
        <h4>{template.rounds[3]?.["round-label"] ?? "決勝"}</h4>
        {finalMatch && <BracketMatch match={finalMatch} />}
        <div className="tournament-bracket-winner">
          <span>WINNER</span>
          <strong aria-label="優勝者記入欄" />
        </div>
        <PlacementFields />
      </section>

      <section className="tournament-bracket-sixteen__side tournament-bracket-sixteen__side--right">
        <div className="tournament-bracket-sixteen__column tournament-bracket-sixteen__column--semi">
          <h4>{template.rounds[2]?.["round-label"]}</h4>
          <div className="tournament-bracket-sixteen__matches tournament-bracket-sixteen__matches--one">
            {rightSemifinal.map((match) => (
              <BracketMatch match={match} connector="left" key={match["match-label"]} />
            ))}
          </div>
        </div>
        <div className="tournament-bracket-sixteen__column tournament-bracket-sixteen__column--quarter">
          <h4>{template.rounds[1]?.["round-label"]}</h4>
          <div className="tournament-bracket-sixteen__matches tournament-bracket-sixteen__matches--two">
            {rightQuarterfinals.map((match) => (
              <BracketMatch match={match} connector="left" key={match["match-label"]} />
            ))}
          </div>
        </div>
        <div className="tournament-bracket-sixteen__column tournament-bracket-sixteen__column--first">
          <h4>{template.rounds[0]?.["round-label"]}</h4>
          <div className="tournament-bracket-sixteen__matches tournament-bracket-sixteen__matches--four">
            {rightFirstRound.map((match) => (
              <BracketMatch match={match} connector="left" key={match["match-label"]} />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

function StandardBracket({ template }: TournamentBracketSheetProps) {
  return (
    <>
      <div className="tournament-bracket-sheet__rounds">
        {template.rounds.map((round, roundIndex) => (
          <section className="tournament-bracket-round" key={round["round-label"]}>
            <h4>{round["round-label"]}</h4>
            <div className="tournament-bracket-round__matches">
              {round.matches.map((match) => (
                <BracketMatch
                  match={match}
                  connector={roundIndex < template.rounds.length - 1 ? "right" : "none"}
                  key={match["match-label"]}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
      {!!template["third-place-slots"] && (
        <section className="tournament-bracket-third-place">
          <h4>3位決定戦</h4>
          <BracketMatch
            match={{
              "match-label": "3位決定戦",
              slots: template["third-place-slots"],
            }}
          />
        </section>
      )}
    </>
  );
}

export function TournamentBracketSheet({ template }: TournamentBracketSheetProps) {
  const maxMatchCount = Math.max(...template.rounds.map((round) => round.matches.length));
  const useSeededSixteenLayout = maxMatchCount === 8 && template.rounds.length === 4;

  return (
    <article
      className="tournament-bracket-sheet"
      data-layout={useSeededSixteenLayout ? "seeded-sixteen" : "standard"}
      data-round-count={template.rounds.length}
      data-max-match-count={maxMatchCount}
    >
      <header className="tournament-bracket-sheet__header">
        <h3>BeyRate</h3>
        <div>
          <strong>トーナメント表</strong>
          <small>名前・勝敗・得点を記入</small>
        </div>
      </header>
      {useSeededSixteenLayout ? (
        <SeededSixteenBracket template={template} />
      ) : (
        <StandardBracket template={template} />
      )}
    </article>
  );
}
