import type { ActiveWorkspaceDraft, DraftCleanupInput, DraftCleanupResult } from "./types";

interface DiscardActiveDraftOptions {
  scope: {
    isStaticWorkspace: boolean;
    activeDraft: ActiveWorkspaceDraft | undefined;
    uid: string;
  };
  confirmDiscard: (message: string) => boolean;
  deleteMatchingDraft: (input: DraftCleanupInput) => Promise<DraftCleanupResult>;
  refreshData: () => Promise<void>;
  setIsBusy: (isBusy: boolean) => void;
  setError: (message: string) => void;
}

/** 確認で許可されたときだけ取得時の下書きに限定して破棄します。 */
export async function discardActiveWorkspaceDraft({
  scope: { isStaticWorkspace, activeDraft, uid }, confirmDiscard, deleteMatchingDraft, refreshData, setIsBusy, setError,
}: DiscardActiveDraftOptions): Promise<void> {
  if (!isStaticWorkspace || !activeDraft) return;
  if (activeDraft["is-publishing"]) {
    setError("公開処理中の一時保存は破棄できません。");
    return;
  }
  if (!confirmDiscard("一時保存を破棄し、公開済みデータに戻しますか？")) return;
  setIsBusy(true);
  setError("");
  try {
    const result = await deleteMatchingDraft({
      uid, collection: activeDraft["draft-kind"], id: activeDraft["target-id"], expected: activeDraft.document,
    });
    if (result === "changed") throw new Error("別端末で更新されています。再読み込みしてください。");
    await refreshData();
  } catch (error) {
    setError(error instanceof Error ? error.message : "一時保存を破棄できませんでした。");
  } finally {
    setIsBusy(false);
  }
}
