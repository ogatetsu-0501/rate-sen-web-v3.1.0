import { PRELIMINARY_ROUND } from "@shared/constants";
import { preliminaryLeagueDisplayName } from "@shared/preliminary";
import type { MatchRecord, TournamentRecord } from "@shared/types";

interface MatchEntryCardListProps {
  matches: readonly MatchRecord[];
  selectedMatchId: string;
  leagueCount: TournamentRecord["preliminary-league-count"];
  nameForPlayer: (id: string) => string;
  onSelectMatch: (id: string) => void;
}

/** 入力順を変えず、対戦カードの名前・入力状態・選択状態を表示する。 */
export function MatchEntryCardList({ matches, selectedMatchId, leagueCount, nameForPlayer, onSelectMatch }: MatchEntryCardListProps) {
  return (
    <div className="match-list-panel">
      {matches.map((match, index) => {
        const isPreliminary = match["round-name"] === PRELIMINARY_ROUND;
        const groupName = match["group-name"];
        const hasGroupName = !!groupName;
        const contextLabel = isPreliminary && hasGroupName
          ? preliminaryLeagueDisplayName(leagueCount, groupName)
          : match["round-name"];
        return (
          <button
            className={match["match-id"] === selectedMatchId
              ? "match-row match-row--selected"
              : "match-row"}
            type="button"
            key={match["match-id"]}
            onClick={() => onSelectMatch(match["match-id"])}
          >
            <span className="match-row__index">{index + 1}</span>
            <span className="match-row__content">
              <strong>{contextLabel}</strong>
              <span className="match-row__players">
                {nameForPlayer(match["player-1-management-id"])}
                <b>vs</b>
                {nameForPlayer(match["player-2-management-id"])}
              </span>
            </span>
            <span className="match-row__state">
              {isPreliminary && <small>対戦順 #{match["match-order"]}</small>}
              <small>{match.status === "completed" ? "入力済み" : "未入力"}</small>
            </span>
          </button>
        );
      })}
    </div>
  );
}
