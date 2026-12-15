import type { PartsData, PublicStatisticsData, RatingStateDocument } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import type { StatisticsDraftState } from "@workspace/features/statistics/types";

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

export interface LegacyHostingActionsOptions {
  data: WorkspaceData;
  partsData: PartsData | null;
  unsyncedPlayerIds: readonly string[];
  statisticsDraft: StatisticsDraftState | null;
  currentStatisticsSourceKey: string;
  assertCanManageGlobal: () => void;
  setIsBusy: (value: boolean) => void;
  setError: (message: string) => void;
  onPublished: (result: HostingWorkspacePublicationResult) => void;
}
