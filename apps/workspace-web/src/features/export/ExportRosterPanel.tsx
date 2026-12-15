import type { PlayerRecord } from "@shared/types";
import { PARTICIPANT_ROSTER_ROW_COUNT } from "./participantRoster";
import { printExportSheet } from "./exportPrint";

interface ExportRosterPanelProps {
  players: PlayerRecord[];
  rosterParticipantIdSet: ReadonlySet<string>;
  selectedCount: number;
  participantCount: number;
  toggleRosterParticipant: (playerId: string) => void;
  selectAllRosterParticipants: () => void;
  clearRosterParticipants: () => void;
}

export function ExportRosterPanel({
  players, rosterParticipantIdSet, selectedCount, participantCount,
  toggleRosterParticipant, selectAllRosterParticipants, clearRosterParticipants,
}: ExportRosterPanelProps) {
  return (
    <section className="export-tool-card export-tool-card--wide">
      <div>
        <h3>参加者名簿</h3>
        <p>大会とは独立して参加者を選択し、受付用名簿をA4縦で作成します。</p>
      </div>
      <div className="export-roster-toolbar">
        <p className="field-note">A4縦1枚に{PARTICIPANT_ROSTER_ROW_COUNT}名分の枠を固定で作成します。選択できる参加者は最大{PARTICIPANT_ROSTER_ROW_COUNT}名です。</p>
        <div className="export-tool-actions">
          {!!players.length && (
            <button className="secondary-action" type="button" onClick={selectAllRosterParticipants}>
              全選択
            </button>
          )}
          {!!selectedCount && (
            <button className="secondary-action" type="button" onClick={clearRosterParticipants}>
              すべて解除
            </button>
          )}
        </div>
      </div>
      <div className="export-roster-picker" aria-label="名簿参加者選択">
        {players.map((player) => (
          <label className="export-roster-player" key={player["management-id"]}>
            <input
              type="checkbox"
              checked={rosterParticipantIdSet.has(player["management-id"])}
              disabled={
                selectedCount >= PARTICIPANT_ROSTER_ROW_COUNT
                && !rosterParticipantIdSet.has(player["management-id"])
              }
              onChange={() => toggleRosterParticipant(player["management-id"])}
            />
            <span>{player["management-id"]}｜{player["player-name"]}</span>
          </label>
        ))}
      </div>
      <div className="export-tool-actions">
        <span className="export-selected-count">選択中: {participantCount}名</span>
        {!!participantCount && (
          <button className="primary-action" type="button" onClick={() => printExportSheet("roster")}>
            A4縦で印刷・PDF保存
          </button>
        )}
      </div>
    </section>
  );
}
