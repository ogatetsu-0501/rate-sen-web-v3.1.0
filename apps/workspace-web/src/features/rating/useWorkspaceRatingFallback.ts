import { useEffect, useState } from "react";
import type { RatingState } from "@shared/types";
import { calculateRatingFallbackInWorker } from "@workspace/lib/workspaceWorkerClient";
import type { WorkspaceData, WorkspaceLoadState } from "@workspace/types/workspaceType";

type RatingFallbackInput = Pick<WorkspaceData, "players" | "tournaments" | "rating-state">;
type RatingFallbackResult = Pick<RatingFallbackInput, "players" | "tournaments"> & {
  states: Record<string, RatingState>;
};
const EMPTY_RATING_STATES: Record<string, RatingState> = {};

/** 公開レートがない場合だけ、現在のデータから暫定レートを計算します。 */
export function useWorkspaceRatingFallback(
  { players, tournaments, "rating-state": publishedRating }: RatingFallbackInput,
  loadState: WorkspaceLoadState,
  setError: (message: string) => void,
): Record<string, RatingState> {
  const [fallbackRating, setFallbackRating] = useState<RatingFallbackResult>();
  const isDataReady = loadState === "ready" || loadState === "empty";

  useEffect(() => {
    setFallbackRating(undefined);
    if (!isDataReady || publishedRating) return;
    const controller = new AbortController();
    void calculateRatingFallbackInWorker(players, tournaments, controller.signal)
      .then((states) => {
        if (!controller.signal.aborted) {
          setFallbackRating({ players, tournaments, states });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setError(error instanceof Error ? error.message : "暫定レートを計算できませんでした。");
        }
      });
    return () => controller.abort();
  }, [players, tournaments, publishedRating, isDataReady, setError]);

  if (publishedRating) return publishedRating.players;
  const isCurrent = isDataReady && fallbackRating?.players === players && fallbackRating.tournaments === tournaments;
  return isCurrent ? fallbackRating.states : EMPTY_RATING_STATES;
}
