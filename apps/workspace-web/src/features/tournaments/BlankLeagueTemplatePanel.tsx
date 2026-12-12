import { LeagueSheet } from "@workspace/features/export/LeagueSheet";
import type { BlankLeagueTemplate } from "./types";

interface BlankLeagueTemplatePanelProps {
  blankLeagueTemplates: BlankLeagueTemplate[];
  hasValidMatchCounts: boolean;
  createBlankLeagueSheets: () => void;
  printBlankLeagueSheets: () => void;
}

export function BlankLeagueTemplatePanel({
  blankLeagueTemplates,
  hasValidMatchCounts,
  createBlankLeagueSheets,
  printBlankLeagueSheets,
}: BlankLeagueTemplatePanelProps) {
  return (
    <section className="blank-league-template">
      <div className="blank-league-template__heading no-print">
        <div>
          <p className="section-kicker">BLANK SHEETS</p>
          <h3>空欄の総当たり表</h3>
          <p className="field-note">
            人数・リーグ数・試合数を決めたあと「総当たり表を作成」を押すと反映します。入力途中には自動生成しません。
          </p>
        </div>
        <div className="blank-league-template__actions">
          <button
            className="secondary-action"
            type="button"
            disabled={!hasValidMatchCounts}
            onClick={createBlankLeagueSheets}
          >
            総当たり表を作成
          </button>
          {!!blankLeagueTemplates.length && (
            <button className="primary-action" type="button" onClick={printBlankLeagueSheets}>
              A4横で空欄表を印刷
            </button>
          )}
        </div>
      </div>
      {!!blankLeagueTemplates.length && (
        <div className="league-sheets blank-league-template__sheets">
          {blankLeagueTemplates.map((template) => (
            <LeagueSheet
              groupName={template.groupName}
              playerIds={template.playerIds}
              matches={template.matches}
              key={template.groupName}
            />
          ))}
        </div>
      )}
    </section>
  );
}
