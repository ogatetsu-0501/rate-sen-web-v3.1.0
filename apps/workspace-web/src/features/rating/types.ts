import type { RatingStateDocument } from "@shared/types/rating";
import type { WorkspaceData } from "@workspace/types/workspaceType";

export type WorkspaceRatingInput = Pick<WorkspaceData,
  "players" | "tournaments" | "rating-replay-prefix" | "rating-replay-history">;

export type WorkspaceRatingResult = Pick<WorkspaceData, "tournaments" | "rating-replay-history"> & {
  "rating-state": RatingStateDocument;
};

export type RatingFallbackInput = Pick<WorkspaceData, "players" | "tournaments" | "rating-state">;
