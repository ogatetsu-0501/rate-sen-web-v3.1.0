import { memo } from "react";
import type { PlayerRecord } from "@shared/types";
import { LeagueSheet } from "./LeagueSheet";
import { ParticipantRosterSheet } from "./ParticipantRosterSheet";
import { TournamentBracketSheet } from "./TournamentBracketSheet";
import { ExportRosterPanel } from "./ExportRosterPanel";
import { useExportRoster } from "./useExportRoster";
import { ExportBracketPanel } from "./ExportBracketPanel";
import { useExportBracket } from "./useExportBracket";
import { ExportLeaguePanel } from "./ExportLeaguePanel";
import { useExportLeague } from "./useExportLeague";

interface ExportViewProps {
  players: PlayerRecord[];
}

/**
 * 大会データの有無に関係なく、総当たり表・トーナメント表・参加者名簿を作成します。
 * 各帳票の設定とプレビューは独立させ、入力途中の値で大会データを変更しません。
 */
export const ExportView = memo(function ExportView({ players }: ExportViewProps) {
  const { leagueConfigs, generatedLeagueSheets, updateLeagueParticipantCount, updateLeagueMatchCount, addLeagueConfig, removeLeagueConfig, createLeagueSheets } =
    useExportLeague();
  const { bracketSpec, seededParticipantCount, generatedBracket, changeBracketSpec, changeSeededParticipantCount, createTournamentBracket } =
    useExportBracket();
  const { rosterParticipantIdSet, rosterParticipants, selectedCount, toggleRosterParticipant, selectAllRosterParticipants, clearRosterParticipants } =
    useExportRoster(players);

  return (
    <section className="workspace-section" aria-labelledby="export-title">
      <header className="section-heading">
        <div>
          <p className="section-kicker">OUTPUT</p>
          <h2 id="export-title">帳票出力</h2>
          <p className="field-note">大会を作成していなくても、必要な帳票だけ個別に作成できます。</p>
        </div>
      </header>

      <div className="export-independent-tools no-print">
        <ExportLeaguePanel
          leagueConfigs={leagueConfigs} hasGeneratedLeagueSheets={!!generatedLeagueSheets.length}
          updateLeagueParticipantCount={updateLeagueParticipantCount} updateLeagueMatchCount={updateLeagueMatchCount}
          addLeagueConfig={addLeagueConfig} removeLeagueConfig={removeLeagueConfig} createLeagueSheets={createLeagueSheets}
        />

        <ExportBracketPanel
          bracketSpec={bracketSpec} seededParticipantCount={seededParticipantCount}
          hasGeneratedBracket={!!generatedBracket}
          changeBracketSpec={changeBracketSpec} changeSeededParticipantCount={changeSeededParticipantCount}
          createTournamentBracket={createTournamentBracket}
        />

        <ExportRosterPanel
          players={players}
          rosterParticipantIdSet={rosterParticipantIdSet}
          selectedCount={selectedCount}
          participantCount={rosterParticipants.length}
          toggleRosterParticipant={toggleRosterParticipant}
          selectAllRosterParticipants={selectAllRosterParticipants}
          clearRosterParticipants={clearRosterParticipants}
        />
      </div>

      {!!generatedLeagueSheets.length && (
        <>
          <div className="participant-roster-preview-heading no-print">
            <div>
              <p className="section-kicker">LEAGUE PREVIEW</p>
              <h3>総当たり表</h3>
            </div>
            <span>{generatedLeagueSheets.length}枚</span>
          </div>
          <div className="league-sheets">
            {generatedLeagueSheets.map((sheet) => (
              <LeagueSheet
                playerIds={sheet.playerIds}
                matches={sheet.matches}
                key={sheet["config-id"]}
              />
            ))}
          </div>
        </>
      )}

      {!!generatedBracket && (
        <>
          <div className="participant-roster-preview-heading no-print">
            <div>
              <p className="section-kicker">BRACKET PREVIEW</p>
              <h3>トーナメント表</h3>
            </div>
          </div>
          <TournamentBracketSheet template={generatedBracket} />
        </>
      )}

      {!!rosterParticipants.length && (
        <>
          <div className="participant-roster-preview-heading no-print">
            <div>
              <p className="section-kicker">ROSTER PREVIEW</p>
              <h3>参加者名簿</h3>
            </div>
            <span>A4縦 1枚</span>
          </div>
          <ParticipantRosterSheet participants={rosterParticipants} />
        </>
      )}
    </section>
  );
});
