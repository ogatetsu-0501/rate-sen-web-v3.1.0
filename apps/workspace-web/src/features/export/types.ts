import type { ScheduledMatch } from "@shared/types";

export interface ParticipantRosterParticipant {
  "management-id": string;
  "player-name": string;
}

export interface ParticipantRosterPage {
  "page-number": number;
  rows: Array<ParticipantRosterParticipant | null>;
}

export interface ParticipantRosterSheetProps {
  participants: ParticipantRosterParticipant[];
  rowsPerPage: number;
}

export interface StandaloneLeagueConfig {
  "config-id": string;
  "participant-count": number;
  "match-count": number;
}

export interface StandaloneLeagueSheet {
  "config-id": string;
  playerIds: string[];
  matches: ScheduledMatch[];
}

export type TournamentBracketSpec =
  | "one-league-standard"
  | "two-league-standard"
  | "two-league-balanced"
  | "three-league-standard"
  | "three-league-balanced"
  | "seeded";
