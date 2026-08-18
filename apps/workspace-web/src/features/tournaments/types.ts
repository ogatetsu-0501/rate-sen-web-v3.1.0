export interface TournamentUpdateInput {
  "tournament-id": string;
  "tournament-name": string;
  "held-on": string;
  "participant-ids": string[];
  "placement-player-ids": string[];
}
