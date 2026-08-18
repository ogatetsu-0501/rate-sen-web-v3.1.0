import type {
  MatchRecord,
  PlayerRecord,
  RatingStateDocument,
  TournamentRecord,
} from "@shared/types";

export interface TournamentBundle {
  tournament: TournamentRecord;
  matches: MatchRecord[];
}

export interface WorkspaceData {
  players: PlayerRecord[];
  tournaments: TournamentBundle[];
  "rating-state": RatingStateDocument | null;
}

export type WorkspacePageKey = "players" | "parts" | "tournaments" | "beys" | "matches" | "export" | "publish";
