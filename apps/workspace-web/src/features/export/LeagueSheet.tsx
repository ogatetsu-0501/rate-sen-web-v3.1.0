import { PRELIMINARY_ROUND } from "@shared/constants";
import type { PreliminaryGroupName, ScheduledMatch } from "@shared/types";
import { participantSlotLabel } from "@workspace/features/tournaments/preliminaryDisplay";

interface LeagueSheetProps {
  groupName?: PreliminaryGroupName;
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

/**
 * 1リーグをA4横1枚で印刷します。
 * 運営現場で参加者名を書き込めるよう、名前は印字せずA/B/C…の枠記号だけ表示します。
 */
export function LeagueSheet({
  groupName = "A",
  playerIds,
  matches,
}: LeagueSheetProps) {
  // 表のセルごとに参加者一覧を探索せず、最初の枠を一度だけ記録する。
  const slotLabels = new Map<string, string>();
  playerIds.forEach((playerId, index) => {
    if (!slotLabels.has(playerId)) slotLabels.set(playerId, participantSlotLabel(index));
  });
  const slotLabel = (playerId: string) => slotLabels.get(playerId) ?? "?";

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
        <h3>BeyRate</h3>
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
                      {slotLabel(playerId)}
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
                      {slotLabel(rowPlayerId)}
                    </span>
                    <span className="league-sheet__name-write-space" aria-hidden="true" />
                  </th>
                  {playerIds.map((columnPlayerId) => {
                    // セルごとの行側・列側記号を先に確定し、表示方向を一貫させます。
                    const isSelf = rowPlayerId === columnPlayerId;
                    const match = matchesByPair.get(matchupKey(rowPlayerId, columnPlayerId));
                    const hasMatch = !isSelf && !!match;
                    const rowLabel = slotLabel(rowPlayerId);
                    const columnLabel = slotLabel(columnPlayerId);
                    const scoreGuideLabel = `( ${rowLabel} - ${columnLabel} )`;

                    return (
                      <td
                        className={hasMatch
                          ? "league-sheet__match-cell"
                          : "league-sheet__match-cell league-sheet__match-cell--disabled"}
                        style={hasMatch ? undefined : { backgroundImage: "none" }}
                        key={columnPlayerId}
                      >
                        {hasMatch ? (
                          <>
                            <span className="league-sheet__order-number">{match["match-order"]}</span>
                            <span className="league-sheet__entry-guide" aria-hidden="true">
                              <span className="league-sheet__result-owner">{rowLabel}</span>

                              {/*
                                元の得失点SVGと同じ 280:56 の比率で描画します。
                                セル横幅100%・セル縦幅50%の枠へSVGを収めることで、
                                横幅か縦幅半分の先に到達した側を基準に等比縮尺されます。
                              */}
                              <svg
                                className="league-sheet__score-guide"
                                data-score-guide={scoreGuideLabel}
                                preserveAspectRatio="xMidYMid meet"
                                viewBox="0 0 280 56"
                              >
                                <text className="league-sheet__score-guide-mark" x="24" y="28">(</text>
                                <text
                                  className="league-sheet__score-guide-label"
                                  textAnchor="middle"
                                  x="88"
                                  y="28"
                                >
                                  {rowLabel}
                                </text>
                                <text
                                  className="league-sheet__score-guide-mark"
                                  textAnchor="middle"
                                  x="140"
                                  y="28"
                                >
                                  -
                                </text>
                                <text
                                  className="league-sheet__score-guide-label"
                                  textAnchor="middle"
                                  x="192"
                                  y="28"
                                >
                                  {columnLabel}
                                </text>
                                <text
                                  className="league-sheet__score-guide-mark"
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
                  {slotLabel(match["player-1-management-id"])}
                </span>
                <b>vs</b>
                <span className="league-sheet__schedule-player">
                  {slotLabel(match["player-2-management-id"])}
                </span>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </article>
  );
}
