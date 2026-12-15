import type { MatchRecord, TournamentRecord, TournamentStatisticsInput } from "./types";

export const MIN_STATISTICS_TOP_LIMIT: number;
export const MAX_STATISTICS_TOP_LIMIT: number;
export const STATISTICS_REGISTERED_BEY_COUNT: 3;

/** 原本から統計に必要な情報だけを取り出します。 */
export function collectTournamentStatisticsInput(
  bundle: { tournament: TournamentRecord; matches: readonly MatchRecord[] },
  beyCount?: number,
): TournamentStatisticsInput;
