import { memo, useMemo } from "react";
import { personalDeltaClass } from "@public/lib/personalDeltaDisplay";
import { formatHeldOn } from "../../lib/date";
import { PersonalMatchHistory } from "./PersonalMatchHistory";
import { ratingChangeText } from "./personalRatingChangeText";
import { buildOwnPartUsage, buildPersonalMatchRows, buildPersonalRatingHistory } from "./personalStats";
import type { LoadedPersonalData } from "./types";

interface PersonalResultsSectionsProps {
  data: LoadedPersonalData;
  playerNames: ReadonlyMap<string, string>;
  partNames: ReadonlyMap<string, string>;
}

export const PersonalResultsSections = memo(function PersonalResultsSections({ data, playerNames, partNames }: PersonalResultsSectionsProps) {
  const { tournaments, playerId } = data;
  const matchRows = useMemo(() => buildPersonalMatchRows(data), [data]);
  const ratingHistory = useMemo(() => buildPersonalRatingHistory(tournaments, playerId), [tournaments, playerId]);
  const adoptionStats = useMemo(() => buildOwnPartUsage(tournaments, playerId), [tournaments, playerId]);

  return (
    <>
      <section className="personal-subsection">
        <h2>レート推移</h2>
        {!ratingHistory.length ? (
          <div className="data-panel empty-state"><p>レート履歴はまだありません。</p></div>
        ) : (
          <div className="data-panel table-scroll">
            <table className="ranking-table personal-rating-history-table">
              <thead><tr><th>開催日</th><th>大会</th><th>順位</th><th>大会後レート</th><th>変動</th></tr></thead>
              <tbody>{ratingHistory.map((row) => (
                <tr key={row.tournamentId}>
                  <td>{formatHeldOn(row.heldOn)}</td>
                  <th scope="row">{row.tournamentName}</th>
                  <td>{row.placement ? `${row.placement}位` : "—"}</td>
                  <td className="rating-number">{row.rating}</td>
                  <td className={personalDeltaClass(row.ratingChange)}>
                    {ratingChangeText(row.ratingChange)}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>

      <PersonalMatchHistory
        matches={matchRows}
        tournaments={tournaments}
        playerId={playerId}
        playerNames={playerNames}
        partNames={partNames}
      />

      <section className="personal-subsection">
        <h2>自分の採用パーツ</h2>
        <p className="personal-subsection-note">本人が大会で登録したベイだけを集計しています。</p>
        {!adoptionStats.length ? (
          <div className="data-panel empty-state"><p>ベイ登録データはまだありません。</p></div>
        ) : (
          <div className="data-panel table-scroll">
            <table className="ranking-table">
              <thead><tr><th>パーツ</th><th>採用ベイ数</th><th>採用率</th></tr></thead>
              <tbody>{adoptionStats.map((stat) => (
                <tr key={stat.partId}>
                  <th scope="row">{partNames.get(stat.partId) ?? stat.partId}</th>
                  <td>{stat.count}</td>
                  <td>{stat.rate}%</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
});
