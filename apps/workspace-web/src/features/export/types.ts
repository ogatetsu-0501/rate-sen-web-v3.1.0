export interface ParticipantRosterParticipant {
  "management-id": string;
  "player-name": string;
}

export interface ParticipantRosterPage {
  "page-number": number;
  rows: Array<ParticipantRosterParticipant | null>;
}

export interface ParticipantRosterSheetProps {
  tournamentName: string;
  heldOn: string;
  participants: ParticipantRosterParticipant[];
  rowsPerPage: number;
}
