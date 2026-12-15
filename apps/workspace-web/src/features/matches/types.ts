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

export interface MatchEntryCardListProps {
  matches: readonly MatchRecord[];
  selectedMatchId: string;
  leagueCount: TournamentRecord["preliminary-league-count"];
  nameForPlayer: (id: string) => string;
  onSelectMatch: (id: string) => void;
}

export interface MatchScoreButtonsProps {
  name: string;
  side: 1 | 2;
  selectedScore: number | null;
  isEditable: boolean;
  onSelect: (score: number) => void;
}

export interface MatchEntryScores {
  player1Score: number | null;
  player2Score: number | null;
  isForfeit: boolean;
}
