import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";
import { MatchScoreButtons } from "./MatchScoreButtons";
import type { useMatchEntryScoreDraft } from "./useMatchEntryScoreDraft";

interface ScoreEditorPlayer {
  shortName: string;
  name: string;
}

interface MatchScoreEditorProps {
  position: number;
  matchCount: number;
  contextLabel: string;
  left: ScoreEditorPlayer;
  right: ScoreEditorPlayer;
  draft: ReturnType<typeof useMatchEntryScoreDraft>;
  isEditable: boolean;
  isBusy: boolean;
  errorMessage: string;
  onSave: () => void;
}

/** 対戦の得点・不戦入力を描画する。保存と画面遷移は親に任せる。 */
export function MatchScoreEditor({
  position, matchCount, contextLabel, left, right, draft, isEditable, isBusy, errorMessage, onSave,
}: MatchScoreEditorProps) {
  return (
    <div className="score-card">
      <div className="score-card__meta">
        <span>入力 {position}/{matchCount}</span>
        <strong>{contextLabel}</strong>
      </div>

      <div className="score-matchup-label">
        <strong>{left.shortName}</strong>
        <span>vs</span>
        <strong>{right.shortName}</strong>
      </div>

      <MatchScoreButtons name={left.name}
        side={1} selectedScore={draft.player1Score} isEditable={isEditable} onSelect={draft.setPlayer1Score} />

      <div className="versus-mark">VS</div>

      <MatchScoreButtons name={right.name}
        side={2} selectedScore={draft.player2Score} isEditable={isEditable} onSelect={draft.setPlayer2Score} />

      <label className="check-field">
        <input type="checkbox" checked={draft.isForfeit} disabled={!isEditable} onChange={(event) => draft.setIsForfeit(event.target.checked)} />
        <span>不戦試合（予選順位には含め、レート計算から除外）</span>
      </label>
      <WorkspaceFormError message={errorMessage} />
      <button className="primary-action" type="button" disabled={isBusy || !isEditable} onClick={onSave}>
        {isBusy ? "保存中…" : "結果を保存して次へ"}
      </button>
    </div>
  );
}
