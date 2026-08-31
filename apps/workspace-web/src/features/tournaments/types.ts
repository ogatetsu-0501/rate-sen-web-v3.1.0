import type {
  FinalsAdvanceMode,
  PreliminaryGroupName,
  PreliminaryLeagueCount,
} from "@shared/types";

export interface TournamentUpdateInput {
  "tournament-id": string;
  "tournament-name": string;
  "held-on": string;
  "participant-ids": string[];
  "preliminary-league-count": PreliminaryLeagueCount;
  "preliminary-match-count": number;
  "preliminary-groups": Partial<Record<PreliminaryGroupName, string[]>>;
  "finals-advance-mode": FinalsAdvanceMode;
  "placement-player-ids": string[];
}
