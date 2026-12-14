import { MAX_SUBMISSION_EVENTS, MIN_SUBMISSION_EVENTS } from "@shared/battle-analysis-count.mjs";
import { PublicFormError } from "@public/components/PublicFormError";
import type { BattleAnalysisDraft } from "./types";
import { FINISH_LABELS, FINISH_POINTS } from "./battleAnalysis";
import { SIDE_LABELS } from "./battleAnalysisDisplay";

interface BattleDraftHistoryProps {
  eventCount: number;
  sortedHistory: Array<{ event: BattleAnalysisDraft["events"][number]; number: number }>;
  canSubmit: boolean;
  isSubmitting: boolean;
  message: string;
  error: string;
  undoLastResult: () => void;
  clearDraft: () => void;
  submitResults: () => Promise<void>;
}

export function BattleDraftHistory({
  eventCount, sortedHistory, canSubmit, isSubmitting, message, error,
  undoLastResult, clearDraft, submitResults,
}: BattleDraftHistoryProps) {
  return (
    <section className="data-panel battle-analysis__history" aria-label="未送信の対戦履歴">
      <div className="battle-analysis__section-head">
        <h2>入力履歴 ({eventCount}件)</h2>
        <div>
          <button type="button" disabled={!eventCount || isSubmitting} onClick={undoLastResult}>最後の1件を取り消す</button>
          <button type="button" disabled={isSubmitting} onClick={clearDraft}>入力をすべて消去</button>
        </div>
      </div>
      {!eventCount && <p>左右の決まり手ボタンから結果を記録してください。</p>}
      {!!sortedHistory.length && (
        <ol className="battle-analysis__event-list">
          {sortedHistory.map(({ event, number }) => (
            <li key={number}>
              <span>#{number}</span>
              <strong>{SIDE_LABELS[event.side]} 勝利</strong>
              <span>{FINISH_LABELS[event.finish]} +{FINISH_POINTS[event.finish]}pt</span>
            </li>
          ))}
        </ol>
      )}
      <button
        type="button"
        className="primary-button battle-analysis__submit"
        disabled={!canSubmit}
        onClick={() => void submitResults()}
      >{isSubmitting ? "送信中…" : `${eventCount}件をサーバーへ送信`}</button>
      <small>{MIN_SUBMISSION_EVENTS}件以上で送信可能（1回最大{MAX_SUBMISSION_EVENTS}件）。送信した記録は取り消せません。</small>
      {!!message && <p role="status">{message}</p>}
      <PublicFormError message={error} />
    </section>
  );
}
