import { useMemo, useState } from "react";
import {
  PRELIMINARY_GROUPS,
  PRELIMINARY_ROUND,
} from "@shared/constants";
import type { PlayerRecord } from "@shared/types";
import { consecutiveMatchCount, tournamentHasPreliminary } from "@core/index";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { LeagueSheet } from "./LeagueSheet";
import { ParticipantRosterSheet } from "./ParticipantRosterSheet";
import {
  buildParticipantRosterParticipants,
  DEFAULT_PARTICIPANT_ROSTER_ROWS_PER_PAGE,
  MAX_PARTICIPANT_ROSTER_ROWS_PER_PAGE,
  MIN_PARTICIPANT_ROSTER_ROWS_PER_PAGE,
} from "./participantRoster";

interface ExportViewProps {
  players: PlayerRecord[];
  tournaments: TournamentBundle[];
  selectedTournamentId: string;
  onSelectTournament: (tournamentId: string) => void;
}

const PARTICIPANT_ROSTER_PAGE_STYLE_ID = "participant-roster-page-style";

function participantRosterRowsPerPageOptions(): number[] {
  const optionCount = MAX_PARTICIPANT_ROSTER_ROWS_PER_PAGE
    - MIN_PARTICIPANT_ROSTER_ROWS_PER_PAGE
    + 1;

  return Array.from(
    { length: optionCount },
    (_, index) => MIN_PARTICIPANT_ROSTER_ROWS_PER_PAGE + index,
  );
}

/**
 * 総当たり表はA4横、参加者名簿はA4縦で印刷します。
 * 名簿印刷時だけ一時的に@pageを縦向きへ切り替え、通常の総当たり表印刷へ影響させません。
 */
export function ExportView({
  players,
  tournaments,
  selectedTournamentId,
  onSelectTournament,
}: ExportViewProps) {
  const [rosterRowsPerPage, setRosterRowsPerPage] = useState(
    DEFAULT_PARTICIPANT_ROSTER_ROWS_PER_PAGE,
  );
  const bundle = tournaments.find((item) => {
    return item.tournament["tournament-id"] === selectedTournamentId;
  }) ?? null;
  const preliminaryMatches = useMemo(() => {
    return (bundle?.matches ?? []).filter((match) => {
      return match["round-name"] === PRELIMINARY_ROUND;
    });
  }, [bundle]);
  const rosterParticipants = useMemo(() => {
    if (!bundle) {
      return [];
    }

    return buildParticipantRosterParticipants(
      bundle.tournament["participant-ids"],
      players,
    );
  }, [bundle, players]);
  const rosterRowsPerPageOptions = participantRosterRowsPerPageOptions();

  function printParticipantRoster() {
    const pageStyle = document.createElement("style");
    pageStyle.id = PARTICIPANT_ROSTER_PAGE_STYLE_ID;
    pageStyle.textContent = "@page { size: A4 portrait; margin: 6mm; }";
    document.head.appendChild(pageStyle);
    document.body.classList.add("print-participant-roster");

    try {
      window.print();
    } finally {
      document.body.classList.remove("print-participant-roster");
      pageStyle.remove();
    }
  }

  return (
    <section className="workspace-section" aria-labelledby="export-title">
      <header className="section-heading">
        <div>
          <p className="section-kicker">OUTPUT</p>
          <h2 id="export-title">帳票出力</h2>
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
          <div className="export-tool-grid no-print">
            <section className="export-tool-card">
              <div>
                <h3>参加者名簿</h3>
                <p>ブレーダーネーム、匿名希望、出欠確認、12桁のブレーダーIDをA4縦で記録します。</p>
              </div>
              <label className="export-tool-card__select">
                <span>1枚あたりの人数</span>
                <select
                  value={rosterRowsPerPage}
                  onChange={(event) => setRosterRowsPerPage(Number(event.target.value))}
                >
                  {rosterRowsPerPageOptions.map((rowsPerPage) => (
                    <option value={rowsPerPage} key={rowsPerPage}>
                      {rowsPerPage}人 / 枚
                    </option>
                  ))}
                </select>
              </label>
              <button className="primary-action" type="button" onClick={printParticipantRoster}>
                A4縦で印刷・PDF保存
              </button>
            </section>

            <section className="export-tool-card">
              <div>
                <h3>総当たり表</h3>
                <p>1リーグにつきA4横1枚で、右側に対戦順を表示します。</p>
              </div>
              {tournamentHasPreliminary(bundle.tournament) ? (
                <button className="primary-action" type="button" onClick={() => window.print()}>
                  A4横で印刷・PDF保存
                </button>
              ) : (
                <p className="empty-message">この大会はトーナメントのみのため、総当たり表はありません。</p>
              )}
            </section>
          </div>

          <div className="participant-roster-preview-heading no-print">
            <div>
              <p className="section-kicker">ROSTER PREVIEW</p>
              <h3>参加者名簿</h3>
            </div>
            <span>{rosterRowsPerPage}人 / 枚</span>
          </div>

          <ParticipantRosterSheet
            tournamentName={bundle.tournament["tournament-name"]}
            heldOn={bundle.tournament["held-on"]}
            participants={rosterParticipants}
            rowsPerPage={rosterRowsPerPage}
          />

          {tournamentHasPreliminary(bundle.tournament) && (
            <>
              <p className="print-note no-print">
                人名欄は空欄です。A/B/C…の枠へ現地で名前を書き込んでください。
                1リーグにつきA4横1枚で、右側の対戦順も同じ枠記号で表示します。
                連戦回数: {consecutiveMatchCount(preliminaryMatches)}
              </p>

              <div className="league-sheets">
                {PRELIMINARY_GROUPS.map((groupName) => {
                  const playerIds = bundle.tournament["preliminary-groups"][groupName] ?? [];
                  if (!playerIds.length) {
                    return null;
                  }
                  return (
                    <LeagueSheet
                      tournamentName={bundle.tournament["tournament-name"]}
                      heldOn={bundle.tournament["held-on"]}
                      groupName={groupName}
                      leagueCount={bundle.tournament["preliminary-league-count"]}
                      playerIds={playerIds}
                      matches={bundle.matches}
                      key={groupName}
                    />
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
