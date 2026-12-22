import type { ScheduledMatch } from "@shared/types";

export interface ParticipantRosterParticipant {
  "management-id": string;
  "player-name": string;
}

export interface ParticipantRosterSheetProps {
  participants: ParticipantRosterParticipant[];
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
  | "thirty-two-player-manual"
  | "seeded";

export interface TournamentBracketMatchTemplate {
  "match-label": string;
  slots: [string, string];
}

export interface TournamentBracketRoundTemplate {
  "round-label": string;
  matches: TournamentBracketMatchTemplate[];
}

export type TournamentBracketLayoutKind =
  | "eight-player-manual"
  | "three-league-standard"
  | "thirty-two-player";

export interface TournamentBracketTemplate {
  rounds: TournamentBracketRoundTemplate[];
  "third-place-slots": [string, string] | null;
  "layout-kind"?: TournamentBracketLayoutKind;
}

export interface TournamentBracketSheetProps {
  template: TournamentBracketTemplate;
}

/** 帳票の印刷対象。 */
export type ExportPrintKind = "league" | "bracket" | "roster";
