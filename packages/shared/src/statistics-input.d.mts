import type { MatchRecord, TournamentRecord, TournamentStatisticsInput } from "./types";

/** 原本から統計に必要な情報だけを取り出します。 */
export function collectTournamentStatisticsInput(
  bundle: { tournament: TournamentRecord; matches: MatchRecord[] },
  beyCount: number,
): TournamentStatisticsInput;
