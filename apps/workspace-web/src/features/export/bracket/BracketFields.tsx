import type { TournamentBracketMatchTemplate, TournamentBracketTemplate } from "../tournamentBracket";

export interface TournamentBracketSheetProps {
  template: TournamentBracketTemplate;
}

interface BracketSlotProps {
  slotLabel: string;
}

function BracketSlot({ slotLabel }: BracketSlotProps) {
  const hideSourceHint = slotLabel === "準決勝1敗者" || slotLabel === "準決勝2敗者";

  return (
    <div className="tournament-bracket-slot">
      <span
        className="tournament-bracket-slot__hint"
        aria-label={hideSourceHint ? slotLabel : undefined}
      >
        {hideSourceHint ? "" : slotLabel}
      </span>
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

export function BracketMatch({ match, connector = "none" }: BracketMatchProps) {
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

export function PlacementFields({ includeThirdPlace }: { includeThirdPlace: boolean }) {
  return (
    <section className="tournament-bracket-placements" aria-label="最終順位記入欄">
      {(includeThirdPlace ? [1, 2, 3, 4] : [1, 2]).map((place) => (
        <div className="tournament-bracket-placement" key={place}>
          <strong>{place}位</strong>
          <span aria-label={`${place}位記入欄`} />
        </div>
      ))}
    </section>
  );
}
