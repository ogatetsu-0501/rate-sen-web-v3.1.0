import { buildConfirmedPreliminaryRankings } from "@core/standings";
import { PRELIMINARY_GROUPS } from "@shared/constants";
import type { MatchRecord, TournamentRecord } from "@shared/types";

/** 試合結果とじゃんけん順から保存用の予選確定レコードを作る。通信は行わない。 */
export function preparePreliminaryFinalization(
  tournament: TournamentRecord,
  matches: MatchRecord[],
  draftedOrders: TournamentRecord["group-janken-orders"],
  timestamp: string,
): TournamentRecord {
  const orders = { ...tournament["group-janken-orders"] };
  for (const group of PRELIMINARY_GROUPS) {
    const draft = draftedOrders[group];
    if (!draft) continue;
    // 同じリーグ内でも別の同率組の確定済みじゃんけん順は保持する。
    const replaced = new Set(draft);
    orders[group] = [...(orders[group] ?? []).filter(id => !replaced.has(id)), ...draft];
  }
  const tournamentWithJanken: TournamentRecord = { ...tournament, "group-janken-orders": orders };
  const rankings = buildConfirmedPreliminaryRankings(tournamentWithJanken, matches);
  return {
    ...tournamentWithJanken,
    "confirmed-preliminary-rankings": rankings,
    "preliminary-finalized-at": timestamp,
    "updated-at": timestamp,
    revision: tournamentWithJanken.revision + 1,
  };
}
