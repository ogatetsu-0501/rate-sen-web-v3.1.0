import type { MatchRecord } from "@shared/types";
import { validateCompletedMatch } from "@core/validation";

export interface MatchEntryScores {
  player1Score: number | null;
  player2Score: number | null;
  isForfeit: boolean;
}

/** 入力内容を検証し、保存用レコードを作る。元の試合も外部データも変更しない。 */
export function prepareMatchScoreSubmission(
  before: MatchRecord,
  scores: MatchEntryScores,
  updatedAt: string,
): MatchRecord {
  const updatedMatch: MatchRecord = {
    ...before,
    "player-1-score": scores.player1Score,
    "player-2-score": scores.player2Score,
    "is-forfeit": scores.isForfeit,
    status: "completed",
    "updated-at": updatedAt,
  };
  validateCompletedMatch(updatedMatch);
  return updatedMatch;
}
