import type { TournamentRecord } from "./types/tournament";

interface RatingEventOrder {
  key: string;
  date: string;
  created: string;
}

export function ratingTournamentEventOrder(tournament: Pick<TournamentRecord,
  "tournament-id" | "revision" | "held-on" | "created-at">): RatingEventOrder;
export function ratingResetEventOrder(id: string, date: string, created: string): RatingEventOrder;
export function compareRatingEvents(left: RatingEventOrder, right: RatingEventOrder): number;
