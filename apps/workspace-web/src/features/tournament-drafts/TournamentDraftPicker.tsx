import { formErrorMessage } from "@shared/formErrorMessage";
import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";
import { useEffect, useRef, useState } from "react";
import type { TournamentDraftSummary } from "./types";

interface TournamentDraftPickerProps {
  isBusy: boolean;
  label?: string;
  onLoad: () => Promise<TournamentDraftSummary[]>;
  onRestore: (summary: TournamentDraftSummary) => Promise<void>;
}

type DraftPickerState =
  | { status: "idle" | "loading" }
  | { status: "load-error"; error: string }
  | { status: "list"; drafts: TournamentDraftSummary[]; error?: string }
  | { status: "restoring"; drafts: TournamentDraftSummary[] };

/** Firestoreの一覧から明示的に選んだ1大会だけを復元します。 */
export function TournamentDraftPicker({ isBusy, onLoad, onRestore, label = "大会" }: TournamentDraftPickerProps) {
  const [state, setState] = useState<DraftPickerState>({ status: "idle" });
  const listButtonRef = useRef<HTMLButtonElement>(null);
  const shouldRestoreFocus = useRef(false);
  const isLoading = state.status === "loading" || state.status === "restoring";
  const drafts = state.status === "list" || state.status === "restoring" ? state.drafts : null;
  const error = state.status === "list" || state.status === "load-error" ? state.error ?? "" : "";

  useEffect(() => {
    const isPickerReady = !isBusy && state.status === "idle";
    if (!isPickerReady || !shouldRestoreFocus.current) return;
    shouldRestoreFocus.current = false;
    const button = listButtonRef.current;
    // 待機中に別の要素へ移ったフォーカスは奪いません。
    if (button && button.ownerDocument.activeElement === button.ownerDocument.body) button.focus();
  }, [isBusy, state.status]);

  async function load() {
    if (isBusy || isLoading) return;
    setState({ status: "loading" });
    try {
      setState({ status: "list", drafts: await onLoad() });
    } catch (caught) {
      setState({ status: "load-error", error: formErrorMessage(caught, "一時保存を取得できませんでした。") });
    }
  }

  async function restore(draft: TournamentDraftSummary, sourceButton: HTMLButtonElement) {
    if (isBusy || state.status !== "list") return;
    const hadFocus = sourceButton.ownerDocument.activeElement === sourceButton;
    if (!window.confirm(`「${draft.name}」の端末入力を一時保存で置き換えますか？`)) return;
    const { drafts } = state;
    setState({ status: "restoring", drafts });
    try {
      await onRestore(draft);
      shouldRestoreFocus.current = hadFocus;
      setState({ status: "idle" });
    } catch (caught) {
      setState({ status: "list", drafts, error: formErrorMessage(caught, "一時保存を復元できませんでした。") });
    }
  }
  return (
    <section className="editor-card" aria-label={`${label}の一時保存から復元`}>
      <button ref={listButtonRef} type="button" className="secondary-action" disabled={isBusy || isLoading}
        onClick={() => void load()}>一時保存した{label}を表示</button>
      {state.status === "loading" && <p role="status">一時保存の一覧を読み込んでいます。</p>}
      {state.status === "restoring" && <p role="status">一時保存を復元しています。</p>}
      <WorkspaceFormError message={error} />
      {drafts && !drafts.length && <p>一時保存した{label}はありません。</p>}
      {drafts?.map(draft => (
        <button type="button" className="record-button" key={draft.id}
          disabled={isBusy || isLoading} onClick={event => void restore(draft, event.currentTarget)}>
          <span>{draft.heldOn}</span><strong>{draft.name}</strong>
          <small>一時保存：{draft.savedAt}</small>
        </button>
      ))}
    </section>
  );
}
