import { PRELIMINARY_ROUND } from "@shared/constants";
import type {
  PreliminaryGroupName,
  ScheduledMatch,
} from "@shared/types";

interface LeagueSheetProps {
  tournamentName: string;
  heldOn: string;
  groupName: PreliminaryGroupName;
  playerIds: string[];
  matches: ScheduledMatch[];
}

interface SummaryHeader {
  label: string;
  priority?: number;
}

const SUMMARY_HEADERS: SummaryHeader[] = [
  { label: "勝数", priority: 1 },
  { label: "合計得点", priority: 3 },
  { label: "合計失点" },
  { label: "得失点差", priority: 2 },
  { label: "順位" },
];

function matchupKey(player1Id: string, player2Id: string): string {
  return [player1Id, player2Id].sort().join(":");
}

function slotLabel(
  groupName: PreliminaryGroupName,
  playerIds: string[],
  playerId: string,
): string {
  const playerIndex = playerIds.indexOf(playerId);
  return `${groupName}${playerIndex + 1}`;
}

/**
 * 1リーグをA4横1枚で印刷します。
 * 運営現場で参加者名を書き込めるよう、名前は印字せずA1/A2…の枠番号だけ表示します。
 */
export function LeagueSheet({
  tournamentName,
  heldOn,
  groupName,
  playerIds,
  matches,
}: LeagueSheetProps) {
  const groupMatches = matches
    .filter((match) => {
      return match["round-name"] === PRELIMINARY_ROUND
        && match["group-name"] === groupName;
    })
    .sort((left, right) => left["match-order"] - right["match-order"]);

  const matchesByPair = new Map(groupMatches.map((match) => [
    matchupKey(
      match["player-1-management-id"],
      match["player-2-management-id"],
    ),
    match,
  ] as const));

  return (
    <article className="league-sheet" data-player-count={playerIds.length}>
      <header className="league-sheet__header">
        <div>
          <h3>{tournamentName || "大会名"}</h3>
          <p>{heldOn || "開催日"}</p>
        </div>
        <strong>{groupName}グループ</strong>
      </header>

      <div className="league-sheet__body">
        <div className="league-sheet__table-wrap">
          <table className="league-sheet__table">
            <colgroup>
              <col className="league-sheet__name-col" />
              {playerIds.map((playerId) => (
                <col className="league-sheet__match-col" key={playerId} />
              ))}
              {SUMMARY_HEADERS.map((header) => (
                <col className="league-sheet__summary-col" key={header.label} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th>登録名</th>
                {playerIds.map((playerId) => (
                  <th className="league-sheet__opponent-name" key={playerId}>
                    <span className="league-sheet__slot-label">
                      {slotLabel(groupName, playerIds, playerId)}
                    </span>
                    <span className="league-sheet__name-write-space" aria-hidden="true" />
                  </th>
                ))}
                {SUMMARY_HEADERS.map((header) => (
                  <th className="league-sheet__summary-heading" key={header.label}>
                    {header.priority !== undefined && (
                      <span
                        className="league-sheet__priority-number"
                        aria-label={`優先順位${header.priority}`}
                      >
                        {header.priority}
                      </span>
                    )}
                    <span className="league-sheet__summary-label">{header.label}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {playerIds.map((rowPlayerId) => (
                <tr key={rowPlayerId}>
                  <th className="league-sheet__row-name">
                    <span className="league-sheet__slot-label">
                      {slotLabel(groupName, playerIds, rowPlayerId)}
                    </span>
                    <span className="league-sheet__name-write-space" aria-hidden="true" />
                  </th>
                  {playerIds.map((columnPlayerId) => {
                    const isSelf = rowPlayerId === columnPlayerId;
                    const match = matchesByPair.get(matchupKey(rowPlayerId, columnPlayerId));
                    const hasMatch = !isSelf && !!match;
                    return (
                      <td
                        className={hasMatch
                          ? "league-sheet__match-cell"
                          : "league-sheet__match-cell league-sheet__match-cell--disabled"}
                        key={columnPlayerId}
                      >
                        {hasMatch ? (
                          <>
                            <span className="league-sheet__order-number">{match["match-order"]}</span>
                            <span className="league-sheet__mark-space" aria-hidden="true" />
                            <span className="league-sheet__score-area" aria-label="得失点記入欄">
                              <svg
                                className="league-sheet__score-space"
                                viewBox="0 0 82 44"
                                preserveAspectRatio="xMidYMid meet"
                                aria-hidden="true"
                              >
                                <text
                                  x="41"
                                  y="22"
                                  textAnchor="middle"
                                  dominantBaseline="middle"
                                >
                                  ( - )
                                </text>
                              </svg>
                            </span>
                          </>
                        ) : (
                          <span className="league-sheet__disabled-mark">-</span>
                        )}
                      </td>
                    );
                  })}
                  {SUMMARY_HEADERS.map((header) => (
                    <td className="league-sheet__summary-cell" key={header.label} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <aside className="league-sheet__schedule">
          <div className="league-sheet__schedule-heading">
            <h4>対戦順</h4>
            <span>{groupMatches.length}試合</span>
          </div>
          <ol>
            {groupMatches.map((match, matchIndex) => (
              <li key={`${groupName}-${match["match-order"]}-${matchIndex}`}>
                <span className="league-sheet__schedule-order">{match["match-order"]}</span>
                <span className="league-sheet__schedule-player">
                  {slotLabel(groupName, playerIds, match["player-1-management-id"])}
                </span>
                <b>vs</b>
                <span className="league-sheet__schedule-player">
                  {slotLabel(groupName, playerIds, match["player-2-management-id"])}
                </span>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </article>
  );
}
