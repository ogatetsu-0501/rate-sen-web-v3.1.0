import type { Dispatch, SetStateAction } from "react";
import type { TournamentDraftSummary } from "@workspace/features/tournament-drafts/types";
import { masterDraftCollectionFor } from "./draftModel";
import { summarizeMasterDraft } from "./draftListPresentation";
import type { loadMasterDrafts, saveMasterDraft } from "./firestoreDrafts";
import type { ActiveWorkspaceDraft, MasterDraftCollection, MasterDraftValue } from "./types";

interface WorkspaceMasterDraftStorageOptions {
  uid: string;
  isStaticWorkspace: boolean;
  activeDraft?: ActiveWorkspaceDraft;
  baseRevision: number;
  masterDraftTokens: Record<string, string>;
  assertCanManageGlobal: () => void;
  currentDraftTargetKey: (kind: MasterDraftCollection, id: string, revision: number) => Promise<string | undefined>;
  saveMasterDraft: typeof saveMasterDraft;
  loadMasterDrafts: typeof loadMasterDrafts;
  setMasterDraftTokens: Dispatch<SetStateAction<Record<string, string>>>;
  setActiveDraft: Dispatch<SetStateAction<ActiveWorkspaceDraft | undefined>>;
}

export function createWorkspaceMasterDraftStorage({
  uid, isStaticWorkspace, activeDraft, baseRevision, masterDraftTokens, assertCanManageGlobal,
  currentDraftTargetKey, saveMasterDraft, loadMasterDrafts, setMasterDraftTokens, setActiveDraft,
}: WorkspaceMasterDraftStorageOptions) {
  /** Cloudflare版の本人専用下書きへ保存し、確定マスターは変更しません。 */
  async function persistMasterDraft(id: string, value: MasterDraftValue, isCurrent?: () => boolean) {
    const kind = masterDraftCollectionFor(value);
    if (!isStaticWorkspace) throw new Error("Cloudflare版専用の一時保存です。");
    if (kind !== "player-drafts") assertCanManageGlobal();
    if (activeDraft && (activeDraft["draft-kind"] !== kind || activeDraft["target-id"] !== id)) throw new Error("別の一時保存を確定または破棄してください。");
    const key = `${kind}:${id}`;
    const baseTargetKey = await currentDraftTargetKey(kind, id, baseRevision);
    if (isCurrent?.() === false) return "";
    const saved = await saveMasterDraft({
      uid, id, value, baseRevision, baseTargetKey, expectedToken: masterDraftTokens[key],
    });
    if (isCurrent?.() === false) return "";
    setMasterDraftTokens(current => ({ ...current, [key]: saved["draft-token"] }));
    setActiveDraft({ "draft-kind": kind, "target-id": id, document: saved });
    // 同じ操作で公開する場合は、Reactの再描画を待たず保存済みトークンを照合します。
    return saved["draft-token"];
  }

  /** 一覧にはパスワードや原本を渡さず、復元先を明示的に選択します。 */
  async function handleLoadMasterDrafts(kind: MasterDraftCollection): Promise<TournamentDraftSummary[]> {
    if (!isStaticWorkspace) throw new Error("Cloudflare版専用の一時保存です。");
    if (kind !== "player-drafts") assertCanManageGlobal();
    return (await loadMasterDrafts(uid, kind)).map(summarizeMasterDraft);
  }

  return { persistMasterDraft, handleLoadMasterDrafts };
}
