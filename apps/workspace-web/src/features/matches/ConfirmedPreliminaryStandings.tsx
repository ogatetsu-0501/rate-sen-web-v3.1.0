import { useMemo } from "react";
import { PRELIMINARY_GROUPS } from "@shared/constants";
import { preliminaryLeagueDisplayName } from "@shared/preliminary";
import type { MatchRecord, TournamentRecord } from "@shared/types";
import { calculateGroupStandings } from "@core/standings";

interface ConfirmedPreliminaryStandingsProps {
  tournament: TournamentRecord;
  matches: MatchRecord[];
  nameForPlayer: (id: string) => string;
}

/** 確定済みの順位表。編集途中の得点は集計に含めない。 */
export function ConfirmedPreliminaryStandings({ tournament, matches, nameForPlayer }: ConfirmedPreliminaryStandingsProps) {
  const groups = useMemo(() => PRELIMINARY_GROUPS.flatMap(groupName => {
    const playerIds = tournament["preliminary-groups"][groupName] ?? [];
    if (!playerIds.length) return [];
    const calculated = calculateGroupStandings(tournament, matches, groupName);
    // 既に確定した大会は、その時点の順位を保持する。新ルールで過去の順位や決勝枠を書き換えない。
    const confirmed = tournament["confirmed-preliminary-rankings"][groupName] ?? [];
    const byId = new Map(calculated.map(standing => [standing["management-id"], standing]));
    const isComplete = confirmed.length === calculated.length && new Set(confirmed).size === confirmed.length
      && confirmed.every(id => byId.has(id));
    const standings = isComplete
      ? confirmed.map((id, index) => ({ ...byId.get(id)!, rank: index + 1, "needs-janken": false }))
      : calculated;
    return [{ groupName, standings }];
  }), [tournament, matches]);

  return (
    <div className="standings-grid">
      {groups.map(({ groupName, standings }) => (
        <article className="standings-card" key={groupName}>
          <h3>{preliminaryLeagueDisplayName(tournament["preliminary-league-count"], groupName)}</h3>
          <ol>
            {standings.map(standing => (
              <li key={standing["management-id"]}>
                <span>{standing.rank}</span>
                <strong>{nameForPlayer(standing["management-id"])}</strong>
                <small>{standing.wins}勝 / 得失点{standing["point-difference"] >= 0 ? "+" : ""}{standing["point-difference"]}</small>
              </li>
            ))}
          </ol>
        </article>
      ))}
    </div>
  );
}
