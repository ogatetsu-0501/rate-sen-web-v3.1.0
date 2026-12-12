import type { PublicTournamentIndexEntry } from "@shared/types";

export interface TournamentHistoryViewProps {
  tournaments: PublicTournamentIndexEntry[];
  catalogVersion?: number | string;
  playerNames: Map<string, string>;
}

