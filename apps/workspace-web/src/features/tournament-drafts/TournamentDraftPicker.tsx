import { useState } from "react";
import type { TournamentDraftSummary } from "./types";

interface TournamentDraftPickerProps {
  isBusy: boolean;
  onLoad: () => Promise<TournamentDraftSummary[]>;
  onRestore: (summary: TournamentDraftSummary) => Promise<void>;
}

/** Firestoreの一覧から明示的に選んだ1大会だけを復元します。 */
export function TournamentDraftPicker({ isBusy, onLoad, onRestore }: TournamentDraftPickerProps) {
  const [drafts, setDrafts] = useState<TournamentDraftSummary[] | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  async function load() {
    setIsLoading(true);
    setError("");
    setDrafts(null);
    try {
      setDrafts(await onLoad());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "一時保存を取得できませんでした。");
    } finally {
      setIsLoading(false);
    }
  }
  async function restore(draft: TournamentDraftSummary) {
    if (!window.confirm(`「${draft.name}」の端末入力を一時保存で置き換えますか？`)) return;
    setError("");
    try {
      await onRestore(draft);
      setDrafts(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "一時保存を復元できませんでした。");
    }
  }
  return (
    <section className="editor-card" aria-label="大会の一時保存から復元">
      <button type="button" className="secondary-action" disabled={isBusy || isLoading}
        onClick={() => void load()}>一時保存した大会を表示</button>
      {!!error && <p className="form-error" role="alert">{error}</p>}
      {drafts && !drafts.length && <p>一時保存した大会はありません。</p>}
      {drafts?.map(draft => (
        <button type="button" className="record-button" key={draft.id}
          disabled={isBusy || isLoading} onClick={() => void restore(draft)}>
          <span>{draft.heldOn}</span><strong>{draft.name}</strong>
          <small>一時保存：{draft.savedAt}</small>
        </button>
      ))}
    </section>
  );
}
