import { currentTimestamp } from "@shared/date";
import type { NoticeEntry } from "@shared/types";
import type { MasterDraftSaveActions } from "@workspace/features/workspace-drafts/types";
import { applyWorkspaceNoticeDraft, buildWorkspaceNotice, removeWorkspaceNotice } from "./noticeDraftChanges";
import type { NoticeDraftInput } from "./types";

interface WorkspaceNoticeActionsOptions extends MasterDraftSaveActions<"notice"> {
  notices: NoticeEntry[];
  editNotices: (update: (current: NoticeEntry[]) => NoticeEntry[]) => void;
}

/** お知らせの保存・削除だけを組み立てる。保存と公開は既存の共通制御に委ねる。 */
export function createWorkspaceNoticeActions({
  isStaticWorkspace, notices, editNotices, assertCanManageGlobal, captureCurrent, runBusy,
  persistMasterDraft, publishMasterDraft, setStatus,
}: WorkspaceNoticeActionsOptions) {
  async function handleSaveNotice(input: NoticeDraftInput, shouldPublish = false) {
    assertCanManageGlobal();
    const notice = buildWorkspaceNotice(input, notices, currentTimestamp());
    const applyLocal = () => editNotices(current => applyWorkspaceNoticeDraft(current, notice["notice-id"], notice));
    if (isStaticWorkspace) {
      const isCurrentSave = captureCurrent();
      let savedToken = "";
      await runBusy(async () => {
        savedToken = await persistMasterDraft(notice["notice-id"], { kind: "notice", notice }, isCurrentSave);
        if (isCurrentSave()) applyLocal();
      }, "お知らせをFirestoreへ一時保存しました。公開は行っていません。", isCurrentSave);
      if (isCurrentSave() && shouldPublish && !!savedToken) await publishMasterDraft(savedToken);
    } else {
      applyLocal();
      setStatus("お知らせを端末内へ保存しました。公開から反映してください。");
    }
  }

  async function handleDeleteNotice(noticeId: string) {
    assertCanManageGlobal();
    const applyLocal = () => editNotices(current => removeWorkspaceNotice(current, noticeId));
    if (isStaticWorkspace) {
      const isCurrentDelete = captureCurrent();
      await runBusy(async () => {
        await persistMasterDraft(noticeId, { kind: "notice", notice: null }, isCurrentDelete);
        if (isCurrentDelete()) applyLocal();
      }, "お知らせの削除予定をFirestoreへ一時保存しました。", isCurrentDelete);
    } else {
      applyLocal();
      setStatus("お知らせを端末内から削除しました。公開から反映してください。");
    }
  }

  return { handleSaveNotice, handleDeleteNotice };
}
