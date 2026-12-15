import { MAX_SEEDED_BRACKET_PARTICIPANTS, MIN_SEEDED_BRACKET_PARTICIPANTS, TOURNAMENT_BRACKET_SPEC_LABELS } from "./tournamentBracket";
import type { TournamentBracketSpec } from "./types";
import { printExportSheet } from "./exportPrint";

function isTournamentBracketSpec(value: string): value is TournamentBracketSpec {
  return Object.hasOwn(TOURNAMENT_BRACKET_SPEC_LABELS, value);
}

interface ExportBracketPanelProps {
  bracketSpec: TournamentBracketSpec;
  seededParticipantCount: number;
  hasGeneratedBracket: boolean;
  changeBracketSpec: (spec: TournamentBracketSpec) => void;
  changeSeededParticipantCount: (count: number) => void;
  createTournamentBracket: () => void;
}

export function ExportBracketPanel({
  bracketSpec, seededParticipantCount, hasGeneratedBracket, changeBracketSpec,
  changeSeededParticipantCount, createTournamentBracket,
}: ExportBracketPanelProps) {
  return (
    <section className="export-tool-card">
      <div>
        <h3>トーナメント表</h3>
        <p>トーナメント仕様を選び、名前・勝敗・得点記入欄付きのA4横トーナメント表を作成します。</p>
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
        {hasGeneratedBracket && (
          <button className="primary-action" type="button" onClick={() => printExportSheet("bracket")}>
            A4横で印刷・PDF保存
          </button>
        )}
      </div>
    </section>
  );
}
