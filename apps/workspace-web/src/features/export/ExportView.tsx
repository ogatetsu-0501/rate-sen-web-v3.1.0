import { memo, useRef, useState } from "react";
import type { PlayerRecord } from "@shared/types";
import { LeagueSheet } from "./LeagueSheet";
import { ParticipantRosterSheet } from "./ParticipantRosterSheet";
import { TournamentBracketSheet } from "./TournamentBracketSheet";
import { ExportRosterPanel } from "./ExportRosterPanel";
import { printExportSheet } from "./exportPrint";
import { useExportRoster } from "./useExportRoster";
import {
  availableStandaloneLeagueMatchCounts,
  buildStandaloneLeagueSheet,
  DEFAULT_STANDALONE_LEAGUE_PARTICIPANTS,
  defaultStandaloneLeagueMatchCount,
  MAX_STANDALONE_LEAGUE_PARTICIPANTS,
  MIN_STANDALONE_LEAGUE_PARTICIPANTS,
} from "./standaloneLeague";
import {
  buildTournamentBracketTemplateForSpec,
  MAX_SEEDED_BRACKET_PARTICIPANTS,
  MIN_SEEDED_BRACKET_PARTICIPANTS,
  normalizeSeededBracketParticipantCount,
  TOURNAMENT_BRACKET_SPEC_LABELS,
} from "./tournamentBracket";
import type {
  StandaloneLeagueConfig,
  StandaloneLeagueSheet,
  TournamentBracketSpec,
  TournamentBracketTemplate,
} from "./types";

interface ExportViewProps {
  players: PlayerRecord[];
}

const DEFAULT_BRACKET_SPEC: TournamentBracketSpec = "three-league-standard";

function isTournamentBracketSpec(value: string): value is TournamentBracketSpec {
  return Object.hasOwn(TOURNAMENT_BRACKET_SPEC_LABELS, value);
}

const DEFAULT_SEEDED_PARTICIPANT_COUNT = 16;

const LEAGUE_PARTICIPANT_COUNT_OPTIONS = Array.from(
  { length: MAX_STANDALONE_LEAGUE_PARTICIPANTS - MIN_STANDALONE_LEAGUE_PARTICIPANTS + 1 },
  (_, index) => MIN_STANDALONE_LEAGUE_PARTICIPANTS + index,
);

function initialLeagueConfig(): StandaloneLeagueConfig {
  return {
    "config-id": "league-1",
    "participant-count": DEFAULT_STANDALONE_LEAGUE_PARTICIPANTS,
    "match-count": defaultStandaloneLeagueMatchCount(DEFAULT_STANDALONE_LEAGUE_PARTICIPANTS),
  };
}

/**
 * 大会データの有無に関係なく、総当たり表・トーナメント表・参加者名簿を作成します。
 * 各帳票の設定とプレビューは独立させ、入力途中の値で大会データを変更しません。
 */
export const ExportView = memo(function ExportView({ players }: ExportViewProps) {
  const nextLeagueConfigNumber = useRef(2);
  const [leagueConfigs, setLeagueConfigs] = useState<StandaloneLeagueConfig[]>([initialLeagueConfig()]);
  const [generatedLeagueSheets, setGeneratedLeagueSheets] = useState<StandaloneLeagueSheet[]>([]);
  const [bracketSpec, setBracketSpec] = useState<TournamentBracketSpec>(DEFAULT_BRACKET_SPEC);
  const [seededParticipantCount, setSeededParticipantCount] = useState(DEFAULT_SEEDED_PARTICIPANT_COUNT);
  const [generatedBracket, setGeneratedBracket] = useState<TournamentBracketTemplate | null>(null);
  const { rosterParticipantIdSet, rosterParticipants, selectedCount, toggleRosterParticipant, selectAllRosterParticipants, clearRosterParticipants } =
    useExportRoster(players);

  function updateLeagueParticipantCount(configId: string, participantCount: number) {
    const nextMatchCount = defaultStandaloneLeagueMatchCount(participantCount);
    setLeagueConfigs((currentConfigs) => currentConfigs.map((config) => {
      const isTargetConfig = config["config-id"] === configId;
      if (!isTargetConfig) {
        return config;
      }
      return {
        ...config,
        "participant-count": participantCount,
        "match-count": nextMatchCount,
      };
    }));
    setGeneratedLeagueSheets([]);
  }

  function updateLeagueMatchCount(configId: string, matchCount: number) {
    setLeagueConfigs((currentConfigs) => currentConfigs.map((config) => {
      const isTargetConfig = config["config-id"] === configId;
      return isTargetConfig ? { ...config, "match-count": matchCount } : config;
    }));
    setGeneratedLeagueSheets([]);
  }

  function addLeagueConfig() {
    const configNumber = nextLeagueConfigNumber.current;
    nextLeagueConfigNumber.current += 1;
    setLeagueConfigs((currentConfigs) => currentConfigs.concat({
      "config-id": `league-${configNumber}`,
      "participant-count": DEFAULT_STANDALONE_LEAGUE_PARTICIPANTS,
      "match-count": defaultStandaloneLeagueMatchCount(DEFAULT_STANDALONE_LEAGUE_PARTICIPANTS),
    }));
    setGeneratedLeagueSheets([]);
  }

  function removeLeagueConfig(configId: string) {
    setLeagueConfigs((currentConfigs) => currentConfigs.filter((config) => {
      return config["config-id"] !== configId;
    }));
    setGeneratedLeagueSheets([]);
  }

  function createLeagueSheets() {
    setGeneratedLeagueSheets(leagueConfigs.map(buildStandaloneLeagueSheet));
  }

  function changeBracketSpec(nextSpec: TournamentBracketSpec) {
    setBracketSpec(nextSpec);
    setGeneratedBracket(null);
  }

  function changeSeededParticipantCount(participantCount: number) {
    const normalizedParticipantCount = normalizeSeededBracketParticipantCount(participantCount);
    setSeededParticipantCount(normalizedParticipantCount);
    setGeneratedBracket(null);
  }

  function createTournamentBracket() {
    setGeneratedBracket(buildTournamentBracketTemplateForSpec(bracketSpec, seededParticipantCount));
  }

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
        <section className="export-tool-card export-tool-card--wide">
          <div>
            <h3>総当たり表</h3>
            <p>リーグごとに参加人数と1人あたり対戦数を設定し、A4横1枚ずつ作成します。</p>
          </div>

          <div className="export-league-configs">
            {leagueConfigs.map((config, configIndex) => {
              const availableMatchCounts = availableStandaloneLeagueMatchCounts(config["participant-count"]);
              return (
                <div className="export-league-config" key={config["config-id"]}>
                  <strong>リーグ{configIndex + 1}</strong>
                  <label>
                    <span>参加人数</span>
                    <select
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
            {!!generatedLeagueSheets.length && (
              <button className="primary-action" type="button" onClick={() => printExportSheet("league")}>
                A4横で印刷・PDF保存
              </button>
            )}
          </div>
        </section>

        <section className="export-tool-card">
          <div>
            <h3>トーナメント表</h3>
            <p>決勝進出仕様を選び、名前・勝敗・得点記入欄付きのA4横トーナメント表を作成します。</p>
          </div>
          <label className="export-tool-card__select">
            <span>トーナメント仕様</span>
            <select
              value={bracketSpec}
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (isTournamentBracketSpec(value)) changeBracketSpec(value);
              }}
            >
              {Object.entries(TOURNAMENT_BRACKET_SPEC_LABELS).map(([spec, label]) => (
                <option value={spec} key={spec}>{label}</option>
              ))}
            </select>
          </label>
          {bracketSpec === "seeded" && (
            <label className="export-tool-card__select">
              <span>参加人数</span>
              <input
                min={MIN_SEEDED_BRACKET_PARTICIPANTS}
                max={MAX_SEEDED_BRACKET_PARTICIPANTS}
                type="number"
                value={seededParticipantCount}
                onChange={(event) => changeSeededParticipantCount(Number(event.target.value))}
              />
            </label>
          )}
          <div className="export-tool-actions">
            <button className="primary-action" type="button" onClick={createTournamentBracket}>
              トーナメント表を作成
            </button>
            {!!generatedBracket && (
              <button className="primary-action" type="button" onClick={() => printExportSheet("bracket")}>
                A4横で印刷・PDF保存
              </button>
            )}
          </div>
        </section>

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
