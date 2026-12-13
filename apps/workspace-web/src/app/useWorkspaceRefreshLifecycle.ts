import { useEffect, useState } from "react";
import type { WorkspaceLoadState } from "@workspace/types/workspaceType";
import { createWorkspaceRefreshGate } from "./workspaceRefreshGate";

interface WorkspaceRefreshLifecycleOptions<Prepared> {
  prepare: (isCurrent: () => boolean) => Promise<Prepared | undefined>;
  applyPrepared: (prepared: Prepared, setLoadState: (loadState: WorkspaceLoadState) => void) => void;
  setError: (message: string) => void;
  setStatus: (message: string) => void;
}

/** 再読込の開始・失敗・離脱を管理し、最新の結果だけを画面へ渡します。 */
export function useWorkspaceRefreshLifecycle<Prepared>({
  prepare, applyPrepared, setError, setStatus,
}: WorkspaceRefreshLifecycleOptions<Prepared>) {
  const [isLoading, setIsLoading] = useState(true);
  const [refreshGate] = useState(createWorkspaceRefreshGate);
  const [loadState, setLoadState] = useState<WorkspaceLoadState>("loading");

  async function refreshData() {
    const isCurrentRefresh = refreshGate.begin();
    setError("");
    setStatus("");
    setLoadState("loading");
    setIsLoading(true);
    try {
      const prepared = await prepare(isCurrentRefresh);
      if (!prepared || !isCurrentRefresh()) return;
      applyPrepared(prepared, setLoadState);
    } catch (caughtError) {
      if (!isCurrentRefresh()) return;
      // 前のデータや空の初期値は上書きせず、画面操作を止めます。
      setLoadState("failed");
      setError(caughtError instanceof Error ? caughtError.message : "データを取得できませんでした。");
    } finally {
      if (isCurrentRefresh()) setIsLoading(false);
    }
  }

  useEffect(() => {
    void refreshData();
    return refreshGate.invalidate;
  }, [refreshGate]);

  return { refreshData, refreshGate, isLoading, loadState };
}
