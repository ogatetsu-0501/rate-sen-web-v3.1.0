import {
  availableStandaloneLeagueMatchCounts, MAX_STANDALONE_LEAGUE_PARTICIPANTS, MIN_STANDALONE_LEAGUE_PARTICIPANTS,
} from "./standaloneLeague";
import { printExportSheet } from "./exportPrint";
import type { StandaloneLeagueConfig } from "./types";

const LEAGUE_PARTICIPANT_COUNT_OPTIONS = Array.from(
  { length: MAX_STANDALONE_LEAGUE_PARTICIPANTS - MIN_STANDALONE_LEAGUE_PARTICIPANTS + 1 },
  (_, index) => MIN_STANDALONE_LEAGUE_PARTICIPANTS + index,
);

interface ExportLeaguePanelProps {
  leagueConfigs: readonly StandaloneLeagueConfig[];
  hasGeneratedLeagueSheets: boolean;
  updateLeagueParticipantCount: (configId: string, participantCount: number) => void;
  updateLeagueMatchCount: (configId: string, matchCount: number) => void;
  addLeagueConfig: () => void;
  removeLeagueConfig: (configId: string) => void;
  createLeagueSheets: () => void;
}

export function ExportLeaguePanel({
  leagueConfigs, hasGeneratedLeagueSheets, updateLeagueParticipantCount, updateLeagueMatchCount,
  addLeagueConfig, removeLeagueConfig, createLeagueSheets,
}: ExportLeaguePanelProps) {
  return (
    <section className="export-tool-card export-tool-card--wide">
      <div>
        <h3>総当たり表</h3>
        <p>リーグごとに参加人数と1人あたり対戦数を設定し、A4横1枚ずつ作成します。</p>
      </div>

      <div className="export-league-configs">
        {leagueConfigs.map((config, configIndex) => {
          const availableMatchCounts = availableStandaloneLeagueMatchCounts(config["participant-count"]);
          const leagueName = `リーグ${configIndex + 1}`;
          return (
            <div className="export-league-config" key={config["config-id"]}>
              <strong>{leagueName}</strong>
              <label>
                <span>参加人数</span>
                <select
                  aria-label={leagueConfigs.length > 1 ? `${leagueName} 参加人数` : undefined}
                  value={config["participant-count"]}
                  onChange={(event) => {
                    const selected = LEAGUE_PARTICIPANT_COUNT_OPTIONS.find(count => String(count) === event.target.value);
                    if (selected !== undefined) updateLeagueParticipantCount(config["config-id"], selected);
                  }}
                >
                  {LEAGUE_PARTICIPANT_COUNT_OPTIONS.map((participantCount) => (
                    <option value={participantCount} key={participantCount}>{participantCount}人</option>
                  ))}
                </select>
              </label>
              <label>
                <span>1人あたり対戦数</span>
                <select
                  aria-label={leagueConfigs.length > 1 ? `${leagueName} 1人あたり対戦数` : undefined}
                  value={config["match-count"]}
                  onChange={(event) => {
                    const selected = availableMatchCounts.find(count => String(count) === event.target.value);
                    if (selected !== undefined) updateLeagueMatchCount(config["config-id"], selected);
                  }}
                >
                  {availableMatchCounts.map((matchCount) => (
                    <option value={matchCount} key={matchCount}>{matchCount}試合</option>
                  ))}
                </select>
              </label>
              {leagueConfigs.length > 1 && (
                <button
                  className="danger-button compact-action"
                  type="button"
                  aria-label={`${leagueName}を削除`}
                  onClick={() => removeLeagueConfig(config["config-id"])}
                >
                  削除
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="export-tool-actions">
        <button className="secondary-action" type="button" onClick={addLeagueConfig}>
          リーグを追加
        </button>
        <button className="primary-action" type="button" onClick={createLeagueSheets}>
          総当たり表を作成
        </button>
        {hasGeneratedLeagueSheets && (
          <button className="primary-action" type="button" onClick={() => printExportSheet("league")}>
            A4横で印刷・PDF保存
          </button>
        )}
      </div>
    </section>
  );
}
