import type { CSSProperties } from "react";
import type { TournamentBracketMatchTemplate, TournamentBracketRoundTemplate } from "../tournamentBracket";
import { BracketMatch, PlacementFields, type TournamentBracketSheetProps } from "./BracketFields";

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

export function BilateralBracket({ template }: TournamentBracketSheetProps) {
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
        <PlacementFields includeThirdPlace={!!template["third-place-slots"]} />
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

/* --------------------------------------------------------------------------
 * 3リーグ通常方式専用レイアウト
 *
 * 座標はユーザーが配置エディタ v8 で確定した 1414 x 1000 キャンバスを基準にします。
 * 名前枠へ接続する線端は固定Y座標を持たず、枠の縦中央から都度算出します。
 * そのため、今後枠の高さやY座標を調整しても接続点だけがずれることはありません。
 * -------------------------------------------------------------------------- */

export function StandardBracket({ template }: TournamentBracketSheetProps) {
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
