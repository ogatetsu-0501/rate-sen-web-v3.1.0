import { useMemo } from "react";
import {
  PRELIMINARY_GROUPS,
  PRELIMINARY_ROUND,
} from "@shared/constants";
import { consecutiveMatchCount } from "@core/index";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { LeagueSheet } from "./LeagueSheet";

interface ExportViewProps {
  tournaments: TournamentBundle[];
  selectedTournamentId: string;
  onSelectTournament: (tournamentId: string) => void;
}

/** 総当たり表と対戦順を、1リーグA4横1枚の印刷形式で出力します。 */
export function ExportView({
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
    </section>
  );
}
