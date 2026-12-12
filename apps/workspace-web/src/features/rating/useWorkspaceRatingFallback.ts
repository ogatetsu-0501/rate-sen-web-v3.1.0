import { useEffect, useState } from "react";
import type { RatingState } from "@shared/types";
import { calculateRatingFallbackInWorker } from "@workspace/lib/workspaceWorkerClient";
import type { WorkspaceData, WorkspaceLoadState } from "@workspace/types/workspaceType";

type RatingFallbackInput = Pick<WorkspaceData, "players" | "tournaments" | "rating-state">;

/** 公開レートがない場合だけ、現在のデータから暫定レートを計算します。 */
export function useWorkspaceRatingFallback(
  { players, tournaments, "rating-state": publishedRating }: RatingFallbackInput,
  loadState: WorkspaceLoadState,
  setError: (message: string) => void,
): Record<string, RatingState> {
  const [fallbackRating, setFallbackRating] = useState<Record<string, RatingState>>({});

  useEffect(() => {
    const isDataReady = loadState === "ready" || loadState === "empty";
    if (!isDataReady || publishedRating) {
      setFallbackRating({});
      return;
    }
    const controller = new AbortController();
    void calculateRatingFallbackInWorker(players, tournaments, controller.signal)
      .then((states) => {
        if (!controller.signal.aborted) {
          setFallbackRating(states);
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setError(error instanceof Error ? error.message : "暫定レートを計算できませんでした。");
        }
      });
    return () => controller.abort();
  }, [players, tournaments, publishedRating, loadState, setError]);

  return publishedRating?.players ?? fallbackRating;
}
