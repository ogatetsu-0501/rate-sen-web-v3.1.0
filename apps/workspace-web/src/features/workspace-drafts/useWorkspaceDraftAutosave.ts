import { useEffect } from "react";
import { saveWorkspaceDraft } from "@workspace/lib/workspaceStore";
import type { WorkspaceData, WorkspaceLoadState } from "@workspace/types/workspaceType";

interface Options {
  accountUid: string;
  data: WorkspaceData;
  isLoading: boolean;
  loadState: WorkspaceLoadState;
  setError: (message: string) => void;
}

/** 端末内へ自動保存し、前の画面状態に対する失敗は現在の表示に出さない。 */
export function useWorkspaceDraftAutosave({
  accountUid, data, isLoading, loadState, setError,
}: Options) {
  useEffect(() => {
    if (isLoading || (loadState !== "ready" && loadState !== "empty")) return;

    let isCurrent = true;
    void saveWorkspaceDraft(accountUid, data).catch((caughtError) => {
      if (isCurrent) {
        setError(caughtError instanceof Error ? caughtError.message : "端末内へ自動保存できませんでした。");
      }
    });
    return () => { isCurrent = false; };
  }, [accountUid, data, isLoading, loadState, setError]);
}
