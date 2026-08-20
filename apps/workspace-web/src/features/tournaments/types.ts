import type {
  FinalsAdvanceMode,
  PreliminaryLeagueCount,
} from "@shared/types";

export interface TournamentUpdateInput {
  "tournament-id": string;
  "tournament-name": string;
  "held-on": string;
  "participant-ids": string[];
  "preliminary-league-count": PreliminaryLeagueCount;
  "preliminary-match-count": number;
  "finals-advance-mode": FinalsAdvanceMode;
  "placement-player-ids": string[];
}
