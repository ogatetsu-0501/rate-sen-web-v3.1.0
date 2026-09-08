import type {
  FinalsAdvanceMode,
  PreliminaryGroupName,
  PreliminaryLeagueCount,
  TournamentFormat,
} from "@shared/types";

export interface TournamentUpdateInput {
  "tournament-id": string;
  "tournament-name": string;
  "held-on": string;
  "participant-ids": string[];
  "tournament-format": TournamentFormat;
  "tournament-seed-player-ids": string[];
  "preliminary-league-count": PreliminaryLeagueCount;
  "preliminary-match-count": number;
  "grants-next-placement-rating-protection": boolean;
  "preliminary-groups": Partial<Record<PreliminaryGroupName, string[]>>;
  "finals-advance-mode": FinalsAdvanceMode;
  "placement-player-ids": string[];
}
