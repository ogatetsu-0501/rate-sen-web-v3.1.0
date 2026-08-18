import { useMemo } from "react";
import {
  PRELIMINARY_GROUPS,
  PRELIMINARY_ROUND,
} from "@shared/constants";
import type {
  MatchRecord,
  PlayerRecord,
  PreliminaryGroupName,
} from "@shared/types";
import { consecutiveMatchCount } from "@core/index";
import type { TournamentBundle } from "@workspace/types/workspaceType";

interface ExportViewProps {
  players: PlayerRecord[];
  tournaments: TournamentBundle[];
  selectedTournamentId: string;
  onSelectTournament: (tournamentId: string) => void;
}

interface LeagueSheetProps {
  bundle: TournamentBundle;
  groupName: PreliminaryGroupName;
  playerIds: string[];
  playersById: Map<string, PlayerRecord>;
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

function registeredName(
  playersById: Map<string, PlayerRecord>,
  playerId: string,
): string {
  return playersById.get(playerId)?.["player-name"] ?? playerId;
}

function matchupKey(player1Id: string, player2Id: string): string {
  return [player1Id, player2Id].sort().join(":");
}

function groupMatchesByPair(
  matches: MatchRecord[],
  groupName: PreliminaryGroupName,
): Map<string, MatchRecord> {
  const entries = matches
    .filter((match) => {
      return match["round-name"] === PRELIMINARY_ROUND
        && match["group-name"] === groupName;
    })
    .map((match) => [
      matchupKey(
        match["player-1-management-id"],
        match["player-2-management-id"],
      ),
      match,
    ] as const);
  return new Map(entries);
}

/** 1リーグをA4横1枚で印刷するための総当たり表＋対戦順です。 */
function LeagueSheet({
  bundle,
  groupName,
  playerIds,
  playersById,
}: LeagueSheetProps) {
  const matchesByPair = groupMatchesByPair(bundle.matches, groupName);
  const groupMatches = bundle.matches
    .filter((match) => {
      return match["round-name"] === PRELIMINARY_ROUND
        && match["group-name"] === groupName;
    })
    .sort((left, right) => left["match-order"] - right["match-order"]);

  return (
    <article className="league-sheet" data-player-count={playerIds.length}>
      <header className="league-sheet__header">
        <div>
          <h3>{bundle.tournament["tournament-name"]}</h3>
          <p>{bundle.tournament["held-on"]}</p>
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
                    {registeredName(playersById, playerId)}
                  </th>
                ))}
                {SUMMARY_HEADERS.map((header) => (
                  <th className="league-sheet__summary-heading" key={header.label}>
                    {header.priority !== undefined && (
                      <span className="league-sheet__priority-number" aria-label={`優先順位${header.priority}`}>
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
                    {registeredName(playersById, rowPlayerId)}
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
                            <span className="league-sheet__score-space">（　-　）</span>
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
            {groupMatches.map((match) => (
              <li key={match["match-id"]}>
                <span className="league-sheet__schedule-order">{match["match-order"]}</span>
                <span className="league-sheet__schedule-player">
                  {registeredName(playersById, match["player-1-management-id"])}
                </span>
                <b>vs</b>
                <span className="league-sheet__schedule-player">
                  {registeredName(playersById, match["player-2-management-id"])}
                </span>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </article>
  );
}

/** 総当たり表と対戦順を、1リーグA4横1枚の印刷形式で出力します。 */
export function ExportView({
  players,
  tournaments,
  selectedTournamentId,
  onSelectTournament,
}: ExportViewProps) {
  const bundle = tournaments.find((item) => {
    return item.tournament["tournament-id"] === selectedTournamentId;
  }) ?? null;
  const preliminaryMatches = useMemo(() => {
    return (bundle?.matches ?? []).filter((match) => {
      return match["round-name"] === PRELIMINARY_ROUND;
    });
  }, [bundle]);
  const playersById = useMemo(() => {
    return new Map(players.map((player) => [player["management-id"], player]));
  }, [players]);

  return (
    <section className="workspace-section" aria-labelledby="export-title">
      <header className="section-heading">
        <div>
          <p className="section-kicker">OUTPUT</p>
          <h2 id="export-title">総当たり表</h2>
        </div>
      </header>

      <label className="wide-select no-print">
        <span>大会</span>
        <select value={selectedTournamentId} onChange={(event) => onSelectTournament(event.target.value)}>
          <option value="">選択してください</option>
          {tournaments.map((item) => (
            <option value={item.tournament["tournament-id"]} key={item.tournament["tournament-id"]}>
              {item.tournament["held-on"]}｜{item.tournament["tournament-name"]}
            </option>
          ))}
        </select>
      </label>

      {!bundle ? (
        <p className="empty-message">大会を選択してください。</p>
      ) : (
        <>
          <div className="export-actions no-print">
            <button className="primary-action" type="button" onClick={() => window.print()}>
              A4横で印刷・PDF保存
            </button>
          </div>
          <p className="print-note no-print">
            1リーグにつきA4横1枚です。左に総当たり表、右にそのグループだけの対戦順を表示します。
            対戦番号は各グループで1から始まります。連戦回数: {consecutiveMatchCount(preliminaryMatches)}
          </p>

          <div className="league-sheets">
            {PRELIMINARY_GROUPS.map((groupName) => {
              const playerIds = bundle.tournament["preliminary-groups"][groupName] ?? [];
              if (!playerIds.length) {
                return null;
              }
              return (
                <LeagueSheet
                  bundle={bundle}
                  groupName={groupName}
                  playerIds={playerIds}
                  playersById={playersById}
                  key={groupName}
                />
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
