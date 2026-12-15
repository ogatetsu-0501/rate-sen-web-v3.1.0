import type { Dispatch, SetStateAction } from "react";
import type { PartsData, PendingLoginCredential } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import type { savePartsDraft } from "@workspace/features/parts/partsStore";
import { applyWorkspaceNoticeDraft } from "@workspace/features/notices/noticeDraftChanges";
import type { restoreSelectedMasterDraft } from "./restoreSelectedMasterDraft";
import type { RestoreSelectedMasterDraftInput } from "./types";

type MasterDraftRestoreOptions = RestoreSelectedMasterDraftInput & {
  isStaticWorkspace: boolean;
  assertCanManageGlobal: () => void;
  captureCurrent: () => () => boolean;
  runBusy: (action: () => Promise<void>, message: string, isCurrent: () => boolean) => Promise<void>;
  restoreSelectedMasterDraft: typeof restoreSelectedMasterDraft;
  savePartsDraft: typeof savePartsDraft;
  setData: Dispatch<SetStateAction<WorkspaceData>>;
  setPendingCredentials: Dispatch<SetStateAction<PendingLoginCredential[]>>;
  setPartsData: Dispatch<SetStateAction<PartsData | null>>;
  setPartsDirty: Dispatch<SetStateAction<boolean>>;
  setMasterDraftTokens: Dispatch<SetStateAction<Record<string, string>>>;
};

/** 選んだ1件だけを復元します。基準版や権限が変わっていれば上書きしません。 */
export async function applySelectedMasterDraftRestore({
  kind, summary, isStaticWorkspace, assertCanManageGlobal, captureCurrent, runBusy,
  restoreSelectedMasterDraft, savePartsDraft, setData, setPendingCredentials, setPartsData, setPartsDirty,
  setMasterDraftTokens, ...source
}: MasterDraftRestoreOptions) {
  if (!isStaticWorkspace) throw new Error("Cloudflare版専用の一時保存です。");
  if (kind !== "player-drafts") assertCanManageGlobal();
  const isCurrent = captureCurrent();
  await runBusy(async () => {
    const restored = await restoreSelectedMasterDraft({
      ...source, kind, summary,
    });
    if (!isCurrent()) return;
    if (restored.kind === "player") {
      setData(restored.data);
      // 復元した選手には以前のセッションのパスワードを引き継ぎません。
      setPendingCredentials(current => current.filter(credential => credential["player-id"] !== summary.id));
    } else if (restored.kind === "parts") {
      setPartsData(savePartsDraft(restored.parts, restored.parts["updated-at"]));
      setPartsDirty(true);
    } else {
      setData(current => {
        return { ...current, notices: applyWorkspaceNoticeDraft(current.notices, summary.id, restored.notice) };
      });
    }
    setMasterDraftTokens(current => ({ ...current, [`${kind}:${summary.id}`]: summary.token }));
  }, "Firestoreの一時保存を復元しました。", isCurrent);
}
