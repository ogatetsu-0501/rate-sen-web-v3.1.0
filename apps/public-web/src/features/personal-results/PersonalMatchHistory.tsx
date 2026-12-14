import { personalDeltaClass } from "@public/lib/personalDeltaDisplay";
import type { BeyDefinition } from "@shared/types";
import { formatHeldOn } from "../../lib/date";
import { summarizePersonalMatchRecord } from "./personalStats";
import { ratingChangeText } from "./personalRatingChangeText";
import type { LoadedTournamentData, PersonalMatchRow } from "./types";

interface PersonalMatchHistoryProps {
  matches: readonly PersonalMatchRow[];
  tournaments: readonly LoadedTournamentData[];
  playerId: string;
  playerNames: ReadonlyMap<string, string>;
  partNames: ReadonlyMap<string, string>;
}

function beyText(
  bey: BeyDefinition,
  partNames: ReadonlyMap<string, string>,
): string {
  return bey.parts.map((partId) => partNames.get(partId) ?? partId).join(" / ");
}

interface PersonalTournamentMatchesProps extends Pick<PersonalMatchHistoryProps, "playerId" | "playerNames" | "partNames"> {
  tournamentId: string;
  tournament: LoadedTournamentData | undefined;
  rows: readonly PersonalMatchRow[];
}

function PersonalTournamentMatches({
  tournamentId, tournament, rows, playerId, playerNames, partNames,
}: PersonalTournamentMatchesProps) {
  const ownBeys = tournament?.privateData["bey-entries"][playerId] ?? [];
  const { matches, wins, losses } = summarizePersonalMatchRecord(rows);
  const placementIndex = tournament?.publicData["placement-player-ids"].indexOf(playerId) ?? -1;
  const placement = placementIndex >= 0 ? placementIndex + 1 : null;

  return (
    <article className="data-panel personal-results-panel">
      <header className="personal-tournament-header">
        <p>{tournament ? formatHeldOn(tournament.index["held-on"]) : ""}</p>
        <h2>{tournament?.index["tournament-name"] ?? tournamentId}</h2>
        <span>{matches}試合 / {wins}勝{losses}敗{placement ? ` / ${placement}位` : ""}</span>
      </header>
      <div className="registered-beys">
        <strong>自分の登録ベイ</strong>
        {ownBeys.length
          ? ownBeys.map((bey, index) => <span key={index}>#{index + 1} {beyText(bey, partNames)}</span>)
          : <span>この大会ではベイ登録なし</span>}
      </div>
      <div className="table-scroll">
        <table className="personal-table">
          <thead><tr><th>区分</th><th>対戦相手</th><th>スコア</th><th>結果</th><th>レート変動</th><th>相手の登録ベイ</th></tr></thead>
          <tbody>{rows.map((row) => {
            const opponentBeys = tournament?.privateData["bey-entries"][row.opponentId] ?? [];
            return (
              <tr key={row.matchId}>
                <td>{row.phaseLabel}</td>
                <th scope="row">{playerNames.get(row.opponentId) ?? row.opponentId}</th>
                <td>{row.ownScore} - {row.opponentScore}</td>
                <td><span className={row.isWin ? "result-badge result-badge--win" : "result-badge result-badge--loss"}>{row.isWin ? "勝ち" : "負け"}</span></td>
                <td className="personal-match-rating-change">
                  <span className={personalDeltaClass(row.ownRatingChange)}><small>自分</small><b>{ratingChangeText(row.ownRatingChange)}</b></span>
                  <span className={personalDeltaClass(row.opponentRatingChange)}><small>相手</small><b>{ratingChangeText(row.opponentRatingChange)}</b></span>
                </td>
                <td>{opponentBeys.length
                  ? opponentBeys.map((bey, index) => <span className="bey-line" key={index}>#{index + 1} {beyText(bey, partNames)}</span>)
                  : <span className="bey-line">登録なし</span>}
                </td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </article>
  );
}

export function PersonalMatchHistory({ matches, tournaments, playerId, playerNames, partNames }: PersonalMatchHistoryProps) {
  const rowsByTournament = new Map<string, PersonalMatchRow[]>();
  for (const row of matches) {
    const list = rowsByTournament.get(row.tournamentId) ?? [];
    list.push(row);
    rowsByTournament.set(row.tournamentId, list);
  }

  const tournamentById = new Map(
    tournaments.map((tournament) => [tournament.index["tournament-id"], tournament]),
  );
  return (
    <section className="personal-subsection">
      <h2>過去の戦績</h2>
      <p className="personal-subsection-note">レート変動は、1大会を1期間として計算するGlicko-2の大会後変動を、各試合の寄与に分解した値です。</p>
      {!rowsByTournament.size ? (
        <div className="data-panel empty-state"><p>戦績はまだありません。</p></div>
      ) : (
        <div className="personal-tournament-list">
          {Array.from(rowsByTournament, ([tournamentId, rows]) => (
            <PersonalTournamentMatches
              key={tournamentId}
              tournamentId={tournamentId}
              tournament={tournamentById.get(tournamentId)}
              rows={rows}
              playerId={playerId}
              playerNames={playerNames}
              partNames={partNames}
            />
          ))}
        </div>
      )}
    </section>
  );
}
