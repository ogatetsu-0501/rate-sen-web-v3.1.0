import type { User } from "firebase/auth";
import type { PartsData, RatingReplayHistory, WorkspaceAccess } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";

export interface ParallelPreviewProps {
  user: User;
  access: WorkspaceAccess;
}

export interface ParallelPreviewData {
  revision: number;
  data: WorkspaceData;
  parts: PartsData;
  history: RatingReplayHistory;
}
