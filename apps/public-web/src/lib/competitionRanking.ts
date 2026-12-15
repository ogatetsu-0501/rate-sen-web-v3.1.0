export const RANKING_PODIUM_LIMIT = 3;

/** 表示順・丸め済みレートをそのまま使い、同率の次は人数分だけ順位を飛ばします。 */
export function* competitionRanking<T extends { rating: number }>(
  ranking: readonly T[],
): Generator<readonly [entry: T, rank: number]> {
  let previousRating: number | null = null;
  let previousRank = 0;
  for (const [index, entry] of ranking.entries()) {
    const rating = entry.rating;
    const rank = previousRating === rating ? previousRank : index + 1;
    previousRating = rating;
    previousRank = rank;
    yield [entry, rank];
  }
}
