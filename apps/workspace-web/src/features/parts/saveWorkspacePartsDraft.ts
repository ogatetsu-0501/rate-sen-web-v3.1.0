import { currentTimestamp } from "@shared/date";
import type { PartsData } from "@shared/types";
import type { MasterDraftValue } from "@workspace/features/workspace-drafts/types";
import { savePartsDraft } from "./partsStore";

interface SaveWorkspacePartsDraftOptions {
  nextPartsData: PartsData;
  shouldPublish: boolean;
  isStaticWorkspace: boolean;
  assertCanManageGlobal: () => void;
  captureCurrent: () => () => boolean;
  runBusy: (action: () => Promise<void>, successMessage: string, isCurrent: () => boolean) => Promise<void>;
  persistMasterDraft: (id: string, value: Extract<MasterDraftValue, { kind: "parts" }>, isCurrent: () => boolean) => Promise<string>;
  publishMasterDraft: (savedToken: string) => Promise<void>;
  setPartsData: (parts: PartsData) => void;
  setPartsDirty: (dirty: boolean) => void;
  setStatus: (message: string) => void;
}

/** 旧方式の端末保存と、現行方式の一時保存・明示された公開を区別します。 */
export async function saveWorkspacePartsDraft({
  nextPartsData, shouldPublish, isStaticWorkspace, assertCanManageGlobal, captureCurrent, runBusy,
  persistMasterDraft, publishMasterDraft, setPartsData, setPartsDirty, setStatus,
}: SaveWorkspacePartsDraftOptions) {
  assertCanManageGlobal();
  if (!isStaticWorkspace) {
    const saved = savePartsDraft(nextPartsData);
    setPartsData(saved);
    setPartsDirty(true);
    setStatus("パーツ変更を端末内へ保存しました。公開サイトへの反映は「公開」から実行してください。");
    return;
  }
  const isCurrentSave = captureCurrent();
  let savedToken = "";
  await runBusy(async () => {
    const updated = { ...nextPartsData, "updated-at": currentTimestamp() };
    savedToken = await persistMasterDraft("master", { kind: "parts", parts: updated }, isCurrentSave);
    // 遅い下書きの保存完了は、別の読み込みや終了後の端末に適用しません。
    if (!isCurrentSave()) return;
    setPartsData(savePartsDraft(updated, updated["updated-at"]));
    setPartsDirty(true);
  }, "パーツ情報をFirestoreへ一時保存しました。公開は行っていません。", isCurrentSave);
  if (isCurrentSave() && shouldPublish && !!savedToken) await publishMasterDraft(savedToken);
}
