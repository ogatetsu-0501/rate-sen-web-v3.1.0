import type { Dispatch, SetStateAction } from "react";
import type { MatchRecord, TournamentRecord } from "@shared/types";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";

export interface WorkspaceMatchActionsOptions {
  data: WorkspaceData;
  setData: Dispatch<SetStateAction<WorkspaceData>>;
  assertCanEditTournament: (tournament: TournamentRecord) => void;
  replaceTournamentBundle: (data: WorkspaceData, bundle: TournamentBundle) => WorkspaceData;
  recalculateWorkspaceInWorker: (data: WorkspaceData) => Promise<WorkspaceData>;
  captureCurrent: () => () => boolean;
  runBusy: (action: () => Promise<void>, message: string, isCurrent?: () => boolean) => Promise<void>;
}

export interface MatchEntryScoreSubmission {
  onSaveMatch: (tournamentId: string, match: MatchRecord) => Promise<void>;
  onError: (message: string) => void;
  onAdvanceAfter: (matchId: string) => void;
}
