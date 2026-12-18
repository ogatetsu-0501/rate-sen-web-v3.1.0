import { buildConfirmedPreliminaryRankings } from "@core/standings";
import type { MatchRecord, TournamentRecord } from "@shared/types";

/** 試合結果とじゃんけん順から保存用の予選確定レコードを作る。通信は行わない。 */
export function preparePreliminaryFinalization(
  tournament: TournamentRecord,
  matches: MatchRecord[],
  draftedOrders: TournamentRecord["group-janken-orders"],
  timestamp: string,
): TournamentRecord {
  const tournamentWithJanken: TournamentRecord = {
    ...tournament,
    "group-janken-orders": {
      ...tournament["group-janken-orders"],
      ...draftedOrders,
    },
  };
  const rankings = buildConfirmedPreliminaryRankings(tournamentWithJanken, matches);
  return {
    ...tournamentWithJanken,
    "confirmed-preliminary-rankings": rankings,
    "preliminary-finalized-at": timestamp,
    "updated-at": timestamp,
    revision: tournamentWithJanken.revision + 1,
  };
}
