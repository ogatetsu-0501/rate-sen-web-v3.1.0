import type { PartsData, PublicStatisticsData, RatingStateDocument } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";

export type HostingWorkspacePublicationInput = {
  data: WorkspaceData;
  partsData: PartsData;
  accessToken: string;
  onProgress: (message: string) => void;
} & (
  | { kind: "all"; statistics: PublicStatisticsData }
  | { kind: "tournaments" }
);

export interface HostingWorkspacePublicationResult {
  publishData: WorkspaceData;
  ratingState: RatingStateDocument;
}

export interface HostingPublishViewProps {
  isBusy: boolean;
  partsDirty: boolean;
  finalizedTournamentCount: number;
  statisticsGeneratedAt: string;
  statisticsIsCurrent: boolean;
  onPublish: (accessToken: string, onProgress: (message: string) => void) => Promise<void>;
  onRepublishTournaments: (accessToken: string, onProgress: (message: string) => void) => Promise<void>;
}
