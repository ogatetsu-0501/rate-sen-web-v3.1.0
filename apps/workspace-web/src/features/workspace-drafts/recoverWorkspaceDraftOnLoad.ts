import type { loadStaticPublicationStatus } from "@workspace/features/publish/staticPublicationClient";
import { resolveMasterPublicationRevision } from "@workspace/features/publish/masterPublication";
import { deleteMatchingWorkspaceDraft, loadActiveWorkspaceDraft, transitionPublicationLock } from "./firestoreDrafts";
import { PUBLICATION_IN_PROGRESS_RELOAD_MESSAGE } from "./messages";
import type { ActiveWorkspaceDraft } from "./types";

interface RecoverWorkspaceDraftOnLoadOptions {
  isStaticWorkspace: boolean;
  initialServerDraft: ActiveWorkspaceDraft | undefined;
  uid: string;
  loadPublicationStatus: () => ReturnType<typeof loadStaticPublicationStatus>;
  onActiveDraft: (draft: ActiveWorkspaceDraft | undefined) => void;
}

/** 再読込時に公開が済んだ下書きだけを照合し、別端末の更新は保持します。 */
export async function recoverWorkspaceDraftOnLoad({
  isStaticWorkspace, initialServerDraft, uid, loadPublicationStatus, onActiveDraft,
}: RecoverWorkspaceDraftOnLoadOptions): Promise<ActiveWorkspaceDraft | undefined> {
  // 公開済みの候補と一致する下書きだけを復旧時に削除します。
  let serverDraft = initialServerDraft;
  onActiveDraft(serverDraft);
  // 先行するブラウザの予約中は再読込でも下書きロックを解除しません。
  if (isStaticWorkspace && serverDraft?.["is-publishing"] && serverDraft["commit-started"] === false) {
    const state = await loadPublicationStatus();
    if (state["publication-reserved"]) throw new Error(PUBLICATION_IN_PROGRESS_RELOAD_MESSAGE);
    await transitionPublicationLock({ uid: uid, collection: serverDraft["draft-kind"],
      id: serverDraft["target-id"], expected: serverDraft.document }, "release");
    serverDraft = await loadActiveWorkspaceDraft(uid);
    onActiveDraft(serverDraft);
  }
  if (isStaticWorkspace && serverDraft) {
    const state = await loadPublicationStatus();
    // 最新候補が別管理者のものでも、本人の配信成功記録で復旧できます。
    const receipt = state["published-draft-receipt"];
    const confirmed = receipt ?? (state.status === "published" && state["published-revision"] === state.revision ? state : undefined);
    const isMatchingMaster = serverDraft["draft-kind"] !== "tournament-drafts"
      && !!resolveMasterPublicationRevision(serverDraft, state)?.isPublished;
    const isPublishedTournament = serverDraft["draft-kind"] === "tournament-drafts" && !!confirmed
      && confirmed.revision <= state["published-revision"]
      && confirmed.revision > serverDraft.document["base-revision"]
      && confirmed["draft-target-id"] === serverDraft["target-id"]
      && confirmed["draft-token"] === serverDraft.document["draft-token"];
    if (isPublishedTournament || isMatchingMaster) {
      const result = await deleteMatchingWorkspaceDraft({
        uid: uid, collection: serverDraft["draft-kind"],
        id: serverDraft["target-id"], expected: serverDraft.document, allowPublishing: true,
      });
      // 削除と並行して別端末が保存した場合も、最新の下書きを取得します。
      serverDraft = await loadActiveWorkspaceDraft(uid);
      onActiveDraft(serverDraft);
      if (result === "changed" && !serverDraft) throw new Error("一時保存が変更されました。再読み込みしてください。");
    }
  }
  return serverDraft;
}
