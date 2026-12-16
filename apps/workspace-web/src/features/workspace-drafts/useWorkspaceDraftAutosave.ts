import { useEffect } from "react";
import { saveWorkspaceDraft } from "@workspace/lib/workspaceStore";
import { WorkspaceStorageError } from "@workspace/lib/workspaceStorageError";
import type { WorkspaceDraftAutosaveOptions } from "./types";

/** 端末内へ自動保存し、前の画面状態に対する失敗は現在の表示に出さない。 */
export function useWorkspaceDraftAutosave({
  accountUid, data, isLoading, loadState, setError,
}: WorkspaceDraftAutosaveOptions) {
  useEffect(() => {
    if (isLoading || (loadState !== "ready" && loadState !== "empty")) return;

    let isCurrent = true;
    void saveWorkspaceDraft(accountUid, data).catch((caughtError) => {
      if (isCurrent) {
        setError(caughtError instanceof WorkspaceStorageError ? caughtError.message : "端末内へ自動保存できませんでした。");
      }
    });
    return () => { isCurrent = false; };
  }, [accountUid, data, isLoading, loadState, setError]);
}
