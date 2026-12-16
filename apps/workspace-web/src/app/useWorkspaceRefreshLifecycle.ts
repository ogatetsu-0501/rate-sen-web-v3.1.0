import { PublicationReflectionPending } from "@workspace/features/publish/publicationReflection";
import { useEffect, useState } from "react";
import type { WorkspaceLoadState } from "@workspace/types/workspaceType";
import { createWorkspaceRefreshGate } from "./workspaceRefreshGate";

type PreparedLoadState = Extract<WorkspaceLoadState, "ready" | "empty">;
const DEFAULT_LOAD_ERROR = "データを取得できませんでした。";

interface WorkspaceRefreshLifecycleOptions<Prepared> {
  prepare: (isCurrent: () => boolean, onWaiting: () => void) => Promise<Prepared | undefined>;
  applyPrepared: (prepared: Prepared) => PreparedLoadState;
  setError: (message: string) => void;
  setStatus: (message: string) => void;
}

/** 再読込の開始・失敗・離脱を管理し、最新の結果だけを画面へ渡します。 */
export function useWorkspaceRefreshLifecycle<Prepared>({
  prepare, applyPrepared, setError, setStatus,
}: WorkspaceRefreshLifecycleOptions<Prepared>) {
  const [refreshGate] = useState(createWorkspaceRefreshGate);
  const [loadState, setLoadState] = useState<WorkspaceLoadState>("loading");

  async function refreshData() {
    const isCurrentRefresh = refreshGate.begin();
    setError("");
    setStatus("");
    setLoadState("loading");
    try {
      const prepared = await prepare(isCurrentRefresh, () => { if (isCurrentRefresh()) setLoadState("reflecting"); });
      if (!isCurrentRefresh()) return;
      if (prepared === undefined) throw new Error(DEFAULT_LOAD_ERROR);
      setLoadState(applyPrepared(prepared));
    } catch (caughtError) {
      if (!isCurrentRefresh()) return;
      if (caughtError instanceof PublicationReflectionPending) {
        setLoadState("reflecting");
        return;
      }
      // 前のデータや空の初期値は上書きせず、画面操作を止めます。
      setLoadState("failed");
      setError(caughtError instanceof Error ? caughtError.message : DEFAULT_LOAD_ERROR);
    }
  }

  useEffect(() => {
    void refreshData();
    return refreshGate.invalidate;
  }, [refreshGate]);

  return { refreshData, refreshGate, isLoading: loadState === "loading", loadState };
}
