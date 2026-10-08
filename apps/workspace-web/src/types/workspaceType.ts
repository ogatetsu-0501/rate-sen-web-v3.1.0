import type {
  MatchRecord,
  NoticeEntry,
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
  notices: NoticeEntry[];
  "rating-state": RatingStateDocument | null;
}

export type WorkspacePageKey = "players" | "parts" | "tournaments" | "beys" | "matches" | "export" | "notices" | "statistics" | "publish";
