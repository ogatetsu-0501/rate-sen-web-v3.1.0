import type { User } from "firebase/auth";
import type { AccountRecord } from "@shared/types";
import type { DecryptedTournamentData, PersonalTournamentData } from "@public/lib/privateTournamentData";
import type { PersonalScope, PersonalScopePlayer } from "@public/lib/personalScopeTypes";
import type { PublicDataBundle } from "@public/lib/publicData";

export interface PersonalResultsViewProps {
  firebaseError: string;
  publicData: PublicDataBundle;
  user: User | null;
}

export type LoadedTournamentData = DecryptedTournamentData;

export type LoadedPersonalData = PersonalTournamentData;

export interface PersonalMatchRow {
  tournamentId: string;
  heldOn: string;
  matchId: string;
  matchOrder: number;
  opponentId: string;
  ownScore: number;
  opponentScore: number;
  ownRatingChange: number | null;
  opponentRatingChange: number | null;
  isWin: boolean;
  phase: "qualifying" | "final";
  phaseLabel: string;
}

export interface PersonalRecordSummary {
  matches: number;
  wins: number;
  losses: number;
  "win-rate": number;
}

export interface PersonalMatchSummary extends PersonalRecordSummary {
  qualifying: PersonalRecordSummary;
  final: PersonalRecordSummary;
  recent: PersonalRecordSummary;
  "points-for": number;
  "points-against": number;
  "point-difference": number;
}

export interface PersonalStanding {
  rank: number;
  rating: number;
  "rating-change": PublicDataBundle["ranking"][number]["rating-change"];
}

export interface PersonalRatingHistoryRow {
  tournamentId: string;
  tournamentName: string;
  heldOn: string;
  rating: number;
  ratingChange: number;
  placement: number | null;
}

export interface PersonalPartUsageRow {
  partId: string;
  count: number;
  rate: number;
}

export interface PersonalOverview {
  standing: PersonalStanding | null;
  "peak-rating": number | null;
  "tournament-count": number;
}

/** 初回設定で使用する認証項目。表示マスターには依存しません。 */
export interface InitialPasswordPlayerLink {
  id: string;
  data: Record<string, unknown> | undefined;
}

export interface InitialPasswordLinkInput {
  loginId: string;
  uid: string;
  players: InitialPasswordPlayerLink[];
  account: Record<string, unknown> | undefined;
  timestamp: string;
}

export interface InitialPasswordLinkPlan {
  playerIdsToLink: string[];
  accountToCreate?: AccountRecord;
}

export interface PersonalResultsDataState {
  linkedPlayers: PersonalScopePlayer[];
  selectedPlayerId: string;
  setSelectedPlayerId: (playerId: string) => void;
  personalData: LoadedPersonalData | null;
  role: PersonalScope["role"];
  isPublicationUpdating?: boolean;
  isLoading: boolean;
  loadError: string;
}

export interface PersonalMatchHistoryProps {
  matches: readonly PersonalMatchRow[];
  tournaments: readonly LoadedTournamentData[];
  playerId: string;
  playerNames: ReadonlyMap<string, string>;
  partNames: ReadonlyMap<string, string>;
}
