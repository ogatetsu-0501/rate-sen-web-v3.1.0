import { derivePlacements, tournamentFormatOf, tournamentHasPreliminary } from "@core/bracket";
import { PRELIMINARY_ROUND } from "@shared/constants";
import type { MatchRecord, TournamentRecord } from "@shared/types";

/** 保存済み試合だけを使い、入力件数と大会確定時の順位を組み立てる。 */
export function summarizeMatchEntryProgress(tournament: TournamentRecord, matches: MatchRecord[]) {
  const tournamentFormat = tournamentFormatOf(tournament);
  const hasPreliminary = tournamentHasPreliminary(tournament);
  let preliminaryCount = 0;
  let completedPreliminaryCount = 0;
  let completedCount = 0;
  for (const match of matches) {
    const isCompleted = match.status === "completed";
    if (isCompleted) completedCount += 1;
    if (match["round-name"] === PRELIMINARY_ROUND) {
      preliminaryCount += 1;
      if (isCompleted) completedPreliminaryCount += 1;
    }
  }
  const placements = derivePlacements(tournament, matches);
  const expectedPlacementCount = Math.min(4, tournament["participant-ids"].length);
  const canFinalizeTournament = placements.length === expectedPlacementCount && !tournament["finalized-at"];
  return { tournamentFormat, hasPreliminary, preliminaryCount, completedPreliminaryCount, completedCount, placements, canFinalizeTournament };
}
