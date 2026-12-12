import { loadActiveWorkspaceDraft, transitionPublicationLock } from "@workspace/features/workspace-drafts/firestoreDrafts";
import type { ActiveWorkspaceDraft, DraftCleanupInput } from "@workspace/features/workspace-drafts/types";
import { releaseStaticReservation } from "./staticPublicationClient";

/** 確定開始済み、または固定していない下書きのロックには触れません。 */
export async function releaseUncommittedPublicationDraft({
  lock, hasCommitStarted, onActiveDraft, onStatus,
}: {
  lock: DraftCleanupInput | undefined;
  hasCommitStarted: boolean;
  onActiveDraft: (draft: ActiveWorkspaceDraft | undefined) => void;
  onStatus: (status: string) => void;
}): Promise<void> {
  if (!lock || hasCommitStarted) return;
  try {
    await transitionPublicationLock(lock, "release");
    onActiveDraft(await loadActiveWorkspaceDraft(lock.uid));
  } catch {
    onStatus("一時保存を保持しています。再読み込みして公開状態を確認してください。");
  }
}

/** 予約解除の通信が失敗しても、既存の公開結果を上書きしません。 */
export async function releasePublicationReservation(apiBaseUrl: string, authToken?: string, token?: string): Promise<void> {
  if (!token || !authToken) return;
  try { await releaseStaticReservation(apiBaseUrl, authToken, token); }
  catch { /* 通信異常時は予約の有効期限で解除されます。 */ }
}
