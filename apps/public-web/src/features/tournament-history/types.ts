import type { PublicTournamentIndexEntry } from "@shared/types";

export interface TournamentHistoryViewProps {
  tournaments: PublicTournamentIndexEntry[];
  playerNames: Map<string, string>;
}
