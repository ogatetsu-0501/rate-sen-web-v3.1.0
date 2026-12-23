import { summarizeTournamentDraft } from "@workspace/features/workspace-drafts/draftListPresentation";
import type { TournamentDraftSummary, WorkspaceTournamentDraftStorageOptions } from "./types";

export function createWorkspaceTournamentDraftStorage({
  uid, data, selectedTournamentId, draftTokens, assertCanEditTournament, currentDraftTargetKey, captureCurrent, runBusy,
  loadTournamentDrafts, saveTournamentDraft, restoreSelectedTournamentDraft, replaceTournamentBundle,
  setData, setDraftTokens, setActiveDraft, setSelectedTournamentId, setError,
}: WorkspaceTournamentDraftStorageOptions) {
  /** 選択中の大会だけをFirestoreへ一時保存します。未確定大会も対象です。 */
  async function handleSaveTournamentDraft() {
    const bundle = data.tournaments.find(item => item.tournament["tournament-id"] === selectedTournamentId);
    if (!bundle) {
      setError("一時保存する大会を選択してください。");
      return;
    }
    const isCurrent = captureCurrent();
    await runBusy(async () => {
      assertCanEditTournament(bundle.tournament);
      const baseRevision = data["cloudflare-preview-revision"] ?? 0;
      const baseTargetKey = await currentDraftTargetKey(selectedTournamentId, baseRevision);
      if (!isCurrent()) return;
      const saved = await saveTournamentDraft({
        uid,
        bundle,
        baseRevision,
        baseTargetKey,
        expectedToken: draftTokens[selectedTournamentId],
      });
      if (!isCurrent()) return;
      setDraftTokens(current => ({ ...current, [selectedTournamentId]: saved["draft-token"] }));
      setActiveDraft({ "draft-kind": "tournament-drafts", "target-id": selectedTournamentId, document: saved });
    }, "大会情報をFirestoreへ一時保存しました。公開は行っていません。", isCurrent);
  }

  /** 本人の下書き一覧を取得し、復元する大会を選択できるようにします。 */
  async function handleLoadTournamentDrafts(): Promise<TournamentDraftSummary[]> {
    return (await loadTournamentDrafts(uid)).map(summarizeTournamentDraft);
  }

  /** 選択した1大会だけを復元し、他の端末入力は変更しません。 */
  async function handleRestoreTournamentDraft(summary: TournamentDraftSummary) {
    const isCurrent = captureCurrent();
    await runBusy(async () => {
      const restored = await restoreSelectedTournamentDraft({
        uid, summary, data, assertCanEditTournament, replaceTournamentBundle,
      });
      if (!isCurrent()) return;
      setData(restored);
      setDraftTokens(current => ({ ...current, [summary.id]: summary.token }));
      setSelectedTournamentId(summary.id);
    }, "Firestoreに一時保存した大会情報を復元しました。", isCurrent);
  }

  return { handleSaveTournamentDraft, handleLoadTournamentDrafts, handleRestoreTournamentDraft };
}
