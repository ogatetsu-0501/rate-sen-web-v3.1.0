import type { CSSProperties } from "react";
import type {
  TournamentBracketMatchTemplate,
  TournamentBracketRoundTemplate,
  TournamentBracketTemplate,
} from "./tournamentBracket";
import "./tournament-bracket-bilateral.css";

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

interface RoundColumnProps {
  round: TournamentBracketRoundTemplate;
  matches: TournamentBracketMatchTemplate[];
  connector: "left" | "right";
  emptyLabel?: string;
}

function RoundColumn({ round, matches, connector, emptyLabel = "" }: RoundColumnProps) {
  return (
    <section className="tournament-bracket-bilateral__column">
      <h4>{round["round-label"]}</h4>
      <div
        className="tournament-bracket-bilateral__matches"
        data-match-count={matches.length}
      >
        {matches.map((match) => (
          <BracketMatch match={match} connector={connector} key={match["match-label"]} />
        ))}
        {!matches.length && emptyLabel && (
          <div className="tournament-bracket-bilateral__empty" aria-hidden="true">
            {emptyLabel}
          </div>
        )}
      </div>
    </section>
  );
}

function splitRound(round: TournamentBracketRoundTemplate) {
  const midpoint = Math.ceil(round.matches.length / 2);
  return {
    left: round.matches.slice(0, midpoint),
    right: round.matches.slice(midpoint),
  };
}

function BilateralBracket({ template }: TournamentBracketSheetProps) {
  const finalRound = template.rounds.at(-1);
  const semifinalRound = template.rounds.at(-2);
  const earlyRounds = template.rounds.slice(0, -2);
  const finalMatch = finalRound?.matches[0];
  const semifinalSplit = semifinalRound ? splitRound(semifinalRound) : null;
  const earlySplits = earlyRounds.map((round) => ({ round, ...splitRound(round) }));
  const sideColumnCount = earlyRounds.length + (semifinalRound ? 1 : 0);
  const sideStyle: CSSProperties = {
    gridTemplateColumns: `repeat(${Math.max(1, sideColumnCount)}, minmax(0, 1fr))`,
  };

  return (
    <div
      className="tournament-bracket-bilateral"
      data-side-columns={sideColumnCount}
      data-round-count={template.rounds.length}
    >
      <section
        className="tournament-bracket-bilateral__side tournament-bracket-bilateral__side--left"
        style={sideStyle}
      >
        {earlySplits.map(({ round, left }) => (
          <RoundColumn
            round={round}
            matches={left}
            connector="right"
            key={`left-${round["round-label"]}`}
          />
        ))}
        {semifinalRound && semifinalSplit && (
          <RoundColumn
            round={semifinalRound}
            matches={semifinalSplit.left}
            connector="right"
          />
        )}
      </section>

      <section className="tournament-bracket-bilateral__center">
        <h4>{finalRound?.["round-label"] ?? "決勝"}</h4>
        {finalMatch && <BracketMatch match={finalMatch} />}
        <div className="tournament-bracket-winner">
          <span>WINNER</span>
          <strong aria-label="優勝者記入欄" />
        </div>
        {!!template["third-place-slots"] && (
          <section className="tournament-bracket-bilateral__third-place">
            <h4>3位決定戦</h4>
            <BracketMatch
              match={{
                "match-label": "3位決定戦",
                slots: template["third-place-slots"],
              }}
            />
          </section>
        )}
        <PlacementFields />
      </section>

      <section
        className="tournament-bracket-bilateral__side tournament-bracket-bilateral__side--right"
        style={sideStyle}
      >
        {semifinalRound && semifinalSplit && (
          <RoundColumn
            round={semifinalRound}
            matches={semifinalSplit.right}
            connector="left"
          />
        )}
        {[...earlySplits].reverse().map(({ round, right }) => (
          <RoundColumn
            round={round}
            matches={right}
            connector="left"
            emptyLabel={right.length ? "" : " "}
            key={`right-${round["round-label"]}`}
          />
        ))}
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
  const semifinalRound = template.rounds.at(-2);
  const finalRound = template.rounds.at(-1);
  const useBilateralLayout = (
    template.rounds.length >= 2
    && template.rounds.length <= 4
    && semifinalRound?.matches.length === 2
    && finalRound?.matches.length === 1
  );

  return (
    <article
      className="tournament-bracket-sheet"
      data-layout={useBilateralLayout ? "bilateral" : "standard"}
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
      {useBilateralLayout ? (
        <BilateralBracket template={template} />
      ) : (
        <StandardBracket template={template} />
      )}
    </article>
  );
}
