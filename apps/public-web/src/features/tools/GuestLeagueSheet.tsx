import { PRELIMINARY_ROUND } from "@shared/constants";
import type { ScheduledMatch } from "@shared/types";
import { guestParticipantLabel } from "./guestLeagueTemplate";

interface GuestLeagueSheetProps {
  title: string;
  heldOn: string;
  participantIds: string[];
  matches: ScheduledMatch[];
}

const SUMMARY_HEADERS = ["勝数", "合計得点", "合計失点", "得失点差", "順位"] as const;

function matchupKey(player1Id: string, player2Id: string): string {
  return [player1Id, player2Id].sort().join(":");
}

/** 公開ツール専用の空欄表です。参加者はA/B/C…表記とし、順位決定優先番号は表示しません。 */
export function GuestLeagueSheet({
  title,
  heldOn,
  participantIds,
  matches,
}: GuestLeagueSheetProps) {
  const groupMatches = matches
    .filter((match) => match["round-name"] === PRELIMINARY_ROUND)
    .sort((left, right) => left["match-order"] - right["match-order"]);
  const matchesByPair = new Map(groupMatches.map((match) => [
    matchupKey(
      match["player-1-management-id"],
      match["player-2-management-id"],
    ),
    match,
  ] as const));

  return (
    <article className="guest-league-sheet" data-player-count={participantIds.length}>
      <header className="guest-league-sheet__header">
        <h3>BeyRate</h3>
      </header>

      <div className="guest-league-sheet__body">
        <div className="guest-league-sheet__table-wrap">
          <table className="guest-league-sheet__table">
            <colgroup>
              <col className="guest-league-sheet__name-col" />
              {participantIds.map((playerId) => (
                <col className="guest-league-sheet__match-col" key={playerId} />
              ))}
              {SUMMARY_HEADERS.map((header) => (
                <col className="guest-league-sheet__summary-col" key={header} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th>参加者</th>
                {participantIds.map((playerId) => (
                  <th className="guest-league-sheet__opponent-name" key={playerId}>
                    <span className="guest-league-sheet__slot-label">
                      {guestParticipantLabel(participantIds, playerId)}
                    </span>
                    <span className="guest-league-sheet__name-write-space" aria-hidden="true" />
                  </th>
                ))}
                {SUMMARY_HEADERS.map((header) => (
                  <th className="guest-league-sheet__summary-heading" key={header}>
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {participantIds.map((rowPlayerId) => (
                <tr key={rowPlayerId}>
                  <th className="guest-league-sheet__row-name">
                    <span className="guest-league-sheet__slot-label">
                      {guestParticipantLabel(participantIds, rowPlayerId)}
                    </span>
                    <span className="guest-league-sheet__name-write-space" aria-hidden="true" />
                  </th>
                  {participantIds.map((columnPlayerId) => {
                    // セルごとの行側・列側記号を先に確定し、表示方向を一貫させます。
                    const isSelf = rowPlayerId === columnPlayerId;
                    const match = matchesByPair.get(matchupKey(rowPlayerId, columnPlayerId));
                    const hasMatch = !isSelf && !!match;
                    const rowLabel = guestParticipantLabel(participantIds, rowPlayerId);
                    const columnLabel = guestParticipantLabel(participantIds, columnPlayerId);
                    const scoreGuideLabel = `( ${rowLabel} - ${columnLabel} )`;

                    return (
                      <td
                        className={hasMatch
                          ? "guest-league-sheet__match-cell"
                          : "guest-league-sheet__match-cell guest-league-sheet__match-cell--disabled"}
                        style={hasMatch ? undefined : { backgroundImage: "none" }}
                        key={columnPlayerId}
                      >
                        {hasMatch ? (
                          <>
                            <span className="guest-league-sheet__order-number">{match["match-order"]}</span>
                            <span className="guest-league-sheet__entry-guide" aria-hidden="true">
                              <span className="guest-league-sheet__result-owner">{rowLabel}</span>

                              {/*
                                元の得失点SVGと同じ 280:56 の比率で描画します。
                                セル横幅100%・セル縦幅50%の枠へSVGを収めることで、
                                横幅か縦幅半分の先に到達した側を基準に等比縮尺されます。
                              */}
                              <svg
                                className="guest-league-sheet__score-guide"
                                data-score-guide={scoreGuideLabel}
                                preserveAspectRatio="xMidYMid meet"
                                viewBox="0 0 280 56"
                              >
                                <text className="guest-league-sheet__score-guide-mark" x="24" y="28">(</text>
                                <text
                                  className="guest-league-sheet__score-guide-label"
                                  textAnchor="middle"
                                  x="88"
                                  y="28"
                                >
                                  {rowLabel}
                                </text>
                                <text
                                  className="guest-league-sheet__score-guide-mark"
                                  textAnchor="middle"
                                  x="140"
                                  y="28"
                                >
                                  -
                                </text>
                                <text
                                  className="guest-league-sheet__score-guide-label"
                                  textAnchor="middle"
                                  x="192"
                                  y="28"
                                >
                                  {columnLabel}
                                </text>
                                <text
                                  className="guest-league-sheet__score-guide-mark"
                                  textAnchor="end"
                                  x="256"
                                  y="28"
                                >
                                  )
                                </text>
                              </svg>
                            </span>
                          </>
                        ) : (
                          <svg
                            data-disabled-diagonal="true"
                            aria-hidden="true"
                            viewBox="0 0 100 100"
                            preserveAspectRatio="none"
                            style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
                          >
                            <line
                              x1="0"
                              y1="0"
                              x2="100"
                              y2="100"
                              stroke="currentColor"
                              strokeWidth="1.3"
                              vectorEffect="non-scaling-stroke"
                            />
                          </svg>
                        )}
                      </td>
                    );
                  })}
                  {SUMMARY_HEADERS.map((header) => (
                    <td className="guest-league-sheet__summary-cell" key={header} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <aside className="guest-league-sheet__schedule">
          <div className="guest-league-sheet__schedule-heading">
            <h4>対戦順</h4>
            <span>{groupMatches.length}試合</span>
          </div>
          <ol>
            {groupMatches.map((match, matchIndex) => (
              <li key={`${match["match-order"]}-${matchIndex}`}>
                <span className="guest-league-sheet__schedule-order">{match["match-order"]}</span>
                <span className="guest-league-sheet__schedule-player">
                  {guestParticipantLabel(participantIds, match["player-1-management-id"])}
                </span>
                <b>vs</b>
                <span className="guest-league-sheet__schedule-player">
                  {guestParticipantLabel(participantIds, match["player-2-management-id"])}
                </span>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </article>
  );
}
